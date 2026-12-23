// Disposable local test. Build the same image as test-backup-rustfs.mjs first.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const image = process.env.NNI_BACKUP_IMAGE || "nni-cde:backup-rustfs-acceptance";
const net = "test-managed-" + randomBytes(6).toString("hex");
const password = randomBytes(24).toString("hex");
const env = { ...process.env, POSTGRES_PASSWORD: password, PGPASSWORD: password,
  NNI_RETENTION_DAYS: process.env.NNI_RETENTION_DAYS || "30" };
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
  const id = start(...client, "-e", "NNI_AGE_RECIPIENT=stub", "-e", "NNI_RETENTION_DAYS", "-v", "/backups", image, "sleep", "500");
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
    assert.equal(first.retention.days, env.NNI_RETENTION_DAYS === "off" ? null : Number(env.NNI_RETENTION_DAYS));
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

    run("cp -a " + src + " /backups/20010203T040506Z");
    asApp("echo 1 >/control/inbox/retention");
    const skipped = await action("snapshot");
    assert.equal(skipped.retention.failed, true);
    assert.equal(skipped.retention.removed, 0);
    run("test -s /backups/20010203T040506Z/storage.tar");
    console.log("PASS failed encrypted export preserves expired backups and reports skipped cleanup");

    // Dedicated fixture with scoped disposable volumes. No credentials or VPS access.
    const retention = start(...client, "-e", "NNI_RETENTION_DAYS=30", "-v", "/backups", image, "sleep", "400");
    const shell = (cmd, input, user = "0") => docker(["exec", "-u", user, "-i", retention, "sh", "-ec", cmd], input);
    const app = (cmd, input) => shell("cd /control/inbox; " + cmd, input, "1000:1000");
    const report = () => JSON.parse(app("cat /control/status.json"));
    const policy = text => app("cat >change; mv -fT change retention", text);
    const snapshotJob = async () => {
      const uuid = randomUUID();
      app("cat >tmp; ln tmp request; rm tmp", uuid + " snapshot -\n");
      await until(() => app("test -e request && echo yes || echo no") === "no");
      const result = report();
      assert.equal(result.job.id, uuid);
      assert.equal(result.job.state, "succeeded");
      return result.retention;
    };
    shell("mkdir -p /data/storage/projects/sample /ops; cat >/data/storage/" + file, data);
    for (const name of ["backup.sh", "backup-managed.sh"]) docker(["cp", "tools/nni/" + name, retention + ":/ops/" + name]);
    const ago = seconds => new Date(Date.now() - seconds * 1000).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const keep = ago(30 * 86400 - 600), floor = ago(31 * 86400), old = ago(32 * 86400);
    const staged = "20000101T010101Z";
    const untouched = [staged, "20991231T000000Z", "20240231T000000Z", "99999999T999999Z", "20010101T010101Z", "20010102T010101Z",
      "20010103T010101Z", "20010104T010101Z", ".20010105T010101Z.pending", "20010106T010101Z", "20010107T010101Z"];
    shell("cd /backups; mv $(sh /ops/backup.sh once) .seed; " +
      "for copy in " + [...untouched, keep, floor, old].join(" ") + "; do cp -a .seed $copy; done; " +
      "mkdir -p .recovery/" + staged + "; touch 20010101T010101Z/.hidden; echo damaged >>20010102T010101Z/db.dump; " +
      "ln -sf /backups/.seed/storage.tar 20010103T010101Z/storage.tar; ln -s .seed 20010108T010101Z; " +
      "ln -f .seed/db.dump 20010104T010101Z/db.dump; " +
      "(cd 20010106T010101Z; echo invalid >db.dump; sha256sum db.dump storage.tar >SHA256SUMS); " +
      "(cd 20010107T010101Z; echo invalid >storage.tar; sha256sum db.dump storage.tar >SHA256SUMS)");
    const protectedCopies = () => shell("cd /backups; test -L 20010108T010101Z; " +
      "for copy in " + untouched.join(" ") + "; do test -s $copy/db.dump && test -s $copy/storage.tar && test -s $copy/SHA256SUMS || exit 2; done");
    docker(["exec", "-d", retention, "sh", "-ec", "PATH=/test-hooks:$PATH exec sh /ops/backup.sh managed >/worker.log 2>&1"]);
    await until(() => shell("test -s /control/status.json && echo yes || echo no") === "yes");
    const scheduled = report().retention;
    assert.equal(scheduled.days, 30);
    assert.equal(scheduled.failed, false);
    assert.equal(scheduled.removed, 1);
    assert(Math.abs(Date.now() / 1000 - scheduled.lastRun) < 60);
    assert.match(shell("cat /worker.log"), /Retention: 30 days; removed 1; failed false/);
    assert(!report().snapshots.some(s => ["20991231T000000Z", "20240231T000000Z", "99999999T999999Z"].includes(s.id)));
    protectedCopies();
    shell("cd /backups; test -s " + keep + "/db.dump; test -s " + floor + "/storage.tar; test ! -e " + old);
    policy("off\n");
    const disabled = await snapshotJob();
    assert.equal(disabled.days, null);
    assert.equal(disabled.lastRun, scheduled.lastRun);
    for (const malformed of ["1\n\n", "3651\n", "1\u0000\n", null]) {
      if (malformed) policy(malformed);
      else app("echo 1 >target; ln -sfn target retention");
      assert.equal((await snapshotJob()).failed, true);
      shell("test -s /backups/" + floor + "/db.dump");
    }
    policy("1\n");
    // Simulate the operator switching retention off while the worker hashes an old file.
    shell("mkdir /test-hooks; cat >/test-hooks/sha256sum; chmod +x /test-hooks/sha256sum",
      "#!/bin/sh\nif test \"$PWD\" = /backups/" + keep + "; then\n" +
      "  gosu 1000:1000 sh -ec 'cd /control/inbox; echo off >change; mv -fT change retention'\n" +
      "fi\nexec busybox sha256sum \"$@\"\n");
    const changed = await snapshotJob();
    assert.equal(changed.failed, true);
    assert.equal(changed.days, null);
    assert.equal(changed.removed, 0);
    shell("test -s /backups/" + keep + "/db.dump; rm /test-hooks/sha256sum");
    policy("1\n");
    const recent = ago(86400 - 600), expired = ago(86400 + 600);
    shell("cd /backups; cp -a .seed " + recent + "; cp -a .seed " + expired);
    const pruned = await snapshotJob();
    assert.equal(pruned.days, 1);
    assert.equal(pruned.failed, false);
    assert.equal(pruned.removed, 3);
    shell("cd /backups; test ! -e " + floor + "; test ! -e " + keep + "; test ! -e " + expired + "; test -s " + recent + "/db.dump");
    protectedCopies();
    assert.equal((await snapshotJob()).removed, 0);
    assert.match(shell("cat /worker.log"), /Retention: 1 day; removed 0; failed false/);
    console.log("PASS scheduled and manual retention, 3-copy floor, UTC expiry, disabled and invalid policies, protected archives");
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
