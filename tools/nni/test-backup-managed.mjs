// Disposable local test. Build the same image as test-backup-rustfs.mjs first.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const image = process.env.NNI_BACKUP_IMAGE || "nni-cde:backup-rustfs-acceptance";
const net = "test-managed-" + randomBytes(6).toString("hex");
const password = randomBytes(24).toString("hex");
const env = { ...process.env, POSTGRES_PASSWORD: password, PGPASSWORD: password };
const docker = (args, input) => execFileSync("docker", args, {
  input, encoding: "utf8", windowsHide: true, env, stdio: "pipe", timeout: 30000,
}).trim();
const ids = [];
function start(...args) {
  const id = docker(["run", "--pull=never", "-d", "--network", net, ...args]);
  ids.push(id);
  return id;
}
async function until(check) {
  for (let i = 0; i < 100; ++i) {
    if (check()) return;
    await sleep(250);
  }
  throw Error("Worker timeout");
}

docker(["network", "create", "--internal", net]);
try {
  start("--network-alias", "db", "-e", "POSTGRES_DB=cde", "-e", "POSTGRES_USER=cde",
    "-e", "POSTGRES_PASSWORD", "postgres:17-alpine");
  const client = ["-e", "PGHOST=db", "-e", "PGDATABASE=cde", "-e", "PGUSER=cde", "-e", "PGPASSWORD", "-v", "/control"];
  const id = start(...client, "-e", "NNI_AGE_RECIPIENT=stub", "-v", "/backups", image, "sleep", "500");
  const run = (script, input, user = "0") => docker(["exec", "-u", user, "-i", id, "sh", "-ec", script], input);
  const asApp = (cmd, input) => run(cmd, input, "1000:1000");
  const sql = query => run("psql -XAt -v ON_ERROR_STOP=1", query);
  const file = "projects/sample/01-test";
  const data = "verified model";
  const hash = createHash("sha256").update(data).digest("hex");
  run("mkdir -p /ops /data/storage/projects/sample; cat >/data/storage/" + file, data);
  for (const name of ["backup.sh", "backup-managed.sh"]) {
    docker(["cp", "tools/nni/" + name, id + ":/ops/" + name]);
  }
  // The local snapshot remains usable even when encrypted export is unavailable.
  run("cat >/ops/backup-export.sh", "echo $1 >/export-attempt\nexit 1\n");
  await until(() => run("pg_isready -q && echo yes || echo no") === "yes");
  sql("CREATE TABLE file_versions(storage_key text,sha256 text); INSERT INTO file_versions VALUES ('" + file + "','" + hash + "');");
  const managed = () => docker(["exec", "-d", id, "sh", "-ec", "exec sh /ops/backup.sh managed >/worker.log 2>&1"]);
  managed();
  const status = () => JSON.parse(asApp("cat /control/status.json"));
  const pending = () => asApp("test -e /control/inbox/request || test -L /control/inbox/request && echo yes || echo no") === "yes";
  const submit = line => asApp("cd /control/inbox; cat >.tmp; chmod 644 .tmp; ln .tmp request; rm .tmp", line);
  async function action(op, snapshot, error) {
    const uuid = randomUUID();
    submit(uuid + " " + op + " " + (snapshot || "-") + "\n");
    await until(() => !pending());
    const result = status();
    assert.equal(result.job.id, uuid);
    assert.equal(result.job.action, op);
    assert.equal(result.job.state, error ? "failed" : "succeeded");
    assert.equal(result.job.error, error);
    if (snapshot) assert.equal(result.job.snapshot, snapshot);
    return result;
  }
  try {
    await until(() => run("test -s /control/status.json && echo yes || echo no") === "yes" && status().snapshots.length === 1);
    const first = status();
    assert.equal(first.job, null);
    const schedule = () => JSON.parse(asApp("cat /control/schedule.json"));
    assert.equal(schedule().copies, 1);
    assert.equal(schedule().schedule, "24h");
    assert(Math.abs(Date.now() - Date.parse(schedule().lastSuccessAt)) < 60000);
    assert(first.totalBytes >= first.freeBytes && first.freeBytes > 0);
    assert(Math.abs(Date.now() / 1000 - first.updatedAt) < 60);
    assert.throws(() => asApp("echo oops >/control/status.json"));
    assert.throws(() => run("timeout 2 sh /ops/backup.sh managed"));
    const snapshot = first.snapshots[0].id;
    assert.equal(run("cat /export-attempt"), snapshot);
    const src = "/backups/" + snapshot;
    assert.match(snapshot, /^\d{8}T\d{6}Z$/);
    assert(first.snapshots[0].dbBytes > 0 && first.snapshots[0].fileBytes > 0);
    console.log("PASS scheduled startup, exclusive worker, read-only metadata and disk metrics");
    asApp("ln -s /etc/passwd /control/inbox/request");
    await until(() => !pending());
    submit(randomUUID() + " verify ../../\n");
    await until(() => !pending());
    submit(randomUUID() + " snapshot -\ninvalid\n");
    await until(() => !pending());
    submit("11111111-1111-1111-1111-111111111111 snapshot -\n");
    await until(() => !pending());
    assert.equal(status().job, null);
    assert.equal(status().snapshots.length, 1);
    console.log("PASS untrusted links, traversal and multiline requests rejected");

    // Keep the first snapshot valid but stale. A later row must not appear in it.
    run("touch -t 202001010000 " + src + "/SHA256SUMS");
    sql("INSERT INTO file_versions SELECT * FROM file_versions;");
    const now = await action("snapshot");
    assert.equal(now.snapshots.length, 2);
    assert.equal(run("cat /export-attempt"), now.job.snapshot);
    assert.equal(schedule().copies, 2);
    assert(now.snapshots.some(s => s.id === now.job.snapshot && s.id !== snapshot));
    const find = result => result.snapshots.find(s => s.id === snapshot);
    assert.equal(find(await action("verify", snapshot)).verified, true);
    run("echo damaged >>" + src + "/storage.tar");
    assert.equal(find(await action("verify", snapshot, "verify_failed")).verified, false);
    await action("restore", snapshot, "verify_failed");
    // A valid archive checksum cannot override a mismatch with file_versions.
    run("cd " + src + "; echo damaged >/data/storage/" + file +
      "; tar -cf storage.tar -C /data storage; sha256sum db.dump storage.tar > SHA256SUMS");
    await action("restore", snapshot, "restore_failed");
    assert.equal(sql("SELECT COUNT(*) FROM file_versions"), "2");
    console.log("PASS manual snapshot, old selection, corrupted archive and mismatched version refused");
    run("cd " + src + "; cat >/data/storage/" + file +
      "; tar -cf storage.tar -C /data storage; sha256sum db.dump storage.tar > SHA256SUMS", data);
    const restored = await action("restore", snapshot);
    assert.equal(find(restored).restored, true);
    assert.equal(find(restored).verified, true);
    const dst = "/backups/.recovery/" + snapshot;
    assert.equal(run("cat " + dst + "/storage/" + file), data);
    assert.equal(run("cat " + dst + "/pgdata/PG_VERSION"), "17");
    run("test ! -f " + dst + "/pgdata/postmaster.pid");
    const isolated = "gosu postgres env -i PATH=\"$PATH\" PGHOST=" + dst + "/pgdata PGUSER=cde PGDATABASE=cde ";
    const ctl = isolated + "pg_ctl -D " + dst + "/pgdata -w ";
    run(ctl + " -l " + dst + "/pgdata/restart.log start");
    try {
      assert.equal(run(isolated + "psql -XAt -c 'SHOW listen_addresses'"), "");
      assert.equal(run(isolated + "psql -XAt -c 'SELECT COUNT(*) FROM file_versions'"), "1");
    } finally { run(ctl + "stop"); }
    assert.equal(sql("SELECT COUNT(*) FROM file_versions"), "2");
    await action("restore", now.job.snapshot, "recovery_exists");
    assert.equal(run("cat " + dst + "/storage/" + file), data);
    console.log("PASS isolated PostgreSQL 17 with no TCP, verified files and no overwrite of live or staged data");
    const small = start(...client, "--tmpfs", "/backups:size=16m", image, "sleep", "300");
    const smallRun = cmd => docker(["exec", small, "sh", "-ec", cmd]);
    smallRun("mkdir -p /data/storage /ops");
    for (const name of ["backup.sh", "backup-managed.sh"]) docker(["cp", "tools/nni/" + name, small + ":/ops/" + name]);
    docker(["exec", "-d", small, "sh", "/ops/backup.sh", "managed"]);
    await until(() => smallRun("test -s /control/schedule.json && echo yes || echo no") === "yes");
    const failed = JSON.parse(smallRun("cat /control/schedule.json"));
    assert.equal(failed.lastError, "low_space");
    assert.equal(failed.lastSuccessAt, null);
    assert.equal(failed.copies, 0);
    assert.equal(smallRun("ls -A /backups"), "");
    console.log("PASS insufficient free space pauses backups and exposes a retry time without partial snapshots");
  } catch (err) {
    console.error(run("tail -60 /worker.log || true"));
    throw err;
  }
} finally {
  for (const id of ids.reverse()) docker(["rm", "-f", "-v", id]);
  docker(["network", "rm", net]);
}
