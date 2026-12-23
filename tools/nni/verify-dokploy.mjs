// Exercise the VPS stack under a random project name, without opening host ports.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { pull, sshReader } from "./pull-backup.mjs";

const hex = n => randomBytes(n).toString("hex");
const name = "nni-dokploy-test-" + hex(6);
const temp = mkdtempSync(join(tmpdir(), name));
const override = join(temp, "test.yml");
const receiver = hex(32);
const env = {
  ...process.env, POSTGRES_PASSWORD: hex(24), ADMIN_EMAIL: "qa@example.invalid",
  ADMIN_PASSWORD: "Qa3!" + hex(22), CDE_SECRET_KEY: hex(32),
  CDE_PUBLIC_URL: "https://nni.example.invalid",
  NNI_STORAGE_ID: hex(16),
  NNI_RUSTFS_ROOT_KEY: hex(10).toUpperCase(), NNI_RUSTFS_ROOT_SECRET: hex(24),
  NNI_FILES_ACCESS_KEY: hex(10).toUpperCase(), NNI_FILES_SECRET_KEY: hex(24),
  NNI_BACKUP_ACCESS_KEY: hex(10).toUpperCase(), NNI_BACKUP_SECRET_KEY: hex(24),
  NNI_TEST_RECEIVER: receiver, NNI_BACKUP_PULL_HASH: createHash("sha256").update(receiver).digest("hex"),
  // Public test recipient only. The corresponding throwaway private key was discarded.
  NNI_AGE_RECIPIENT: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIUnb5oAVJxZPccY7tlDUyPoWQUwASydvxL/SX4t7qKr",
  NNI_BACKUP_IMAGE: process.env.NNI_BACKUP_IMAGE || "nni-cde:backup-rustfs-acceptance",
  NNI_RETENTION_DAYS: "30",
  NNI_IMAGE: process.env.NNI_IMAGE || "nni-cde:community",
};
writeFileSync(override, 'services:\n  app:\n    image: ${NNI_IMAGE}\n  backup:\n    image: ${NNI_BACKUP_IMAGE}\n    healthcheck:\n      interval: 2s\n');
const compose = (...args) => execFileSync("docker", [
  "compose", "-p", name, "-f", "docker-compose.dokploy.yml", "-f", override, ...args,
], { encoding: "utf8", env, timeout: 180000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const backup = (...args) => compose("exec", "-T", "backup", "sh", "/ops/backup.sh", ...args);
const editFixture = script => compose("exec", "-T", "backup", "sh", "-ec", script);

// Runs entirely in the disposable app container. No host port or credential in argv.
async function exerciseStorage(id) {
  const { default: assert } = await import("node:assert/strict");
  const { randomBytes, createHash } = await import("node:crypto");
  const { setTimeout: sleep } = await import("node:timers/promises");
  const base = "http://127.0.0.1:8080/api/v1";
  const projects = "/admin/storage/projects";
  const backups = "/admin/storage/backups";
  const transfer = "/backup-transfer";
  const receiver = { authorization: "Backup " + process.env.NNI_TEST_RECEIVER };
  const session = {};
  async function request(path, status, body, headers = session, method = body ? "POST" : "GET") {
    const form = body instanceof FormData;
    const response = await fetch(base + path, {
      method, redirect: "error", headers: { ...headers, ...(body && !form ? { "content-type": "application/json" } : {}) },
      body: form ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status, method + " " + path + " returned HTTP " + response.status);
    return response;
  }
  const get = async path => (await request(path, 200)).json();
  for (const path of [projects, backups, transfer]) await request(path, 401);
  await request(backups, 401, undefined, receiver);
  const password = process.env.ADMIN_PASSWORD;
  const login = await request("/auth/login", 200, { email: process.env.ADMIN_EMAIL, password });
  session.cookie = login.headers.getSetCookie().find(c => c.startsWith("cde_session="))?.split(";")[0];
  assert(session.cookie);
  assert((await login.json()).mustChangePassword);
  await request(backups, 403);
  await request("/auth/password", 200, { currentPassword: password, newPassword: "Test4!" + randomBytes(24).toString("hex") });
  await request(transfer, 401);
  const project = await (await request("/projects", 200, { name: "Storage test", code: "STORE" })).json();
  const root = "/projects/" + project.id + "/folders/";
  const folder = (await get(root + project.rootFolderId + "/contents")).folders[0];
  const upload = (text, status) => {
    const body = new FormData();
    body.set("file", new Blob([text]), "fixture.txt");
    return request(root + folder.id + "/files", status, body);
  };
  await request(projects + "/" + project.id, 200, { limitBytes: 4 }, session, "PUT");
  await upload("data", 200);
  await upload("x", 400);
  const usage = async () => (await get(projects)).projects.find(p => p.id === project.id);
  assert.deepEqual(await usage(), { id: project.id, name: "Storage test", versions: 1, bytes: 4, limitBytes: 4 });

  async function poll(done) {
    for (let limit = 0; limit < 80; limit++) {
      const state = await get(backups);
      if (done(state)) return state;
      await sleep(500);
    }
    throw Error("Timeout waiting for backup worker");
  }
  const initial = await poll(s => !s.stale && s.snapshots[0]?.id === id && s.portable?.id === id);
  assert.equal(initial.retention.days,30);
  const retention = "/admin/storage/retention";
  await request(retention,400,{days:10,previousDays:30,confirm:false},session,"PUT");
  await request(retention,200,{days:45,previousDays:30,confirm:false},session,"PUT");
  assert.equal((await get(backups)).retention.days,45);
  await request(retention,200,{days:null,previousDays:45,confirm:false},session,"PUT");
  assert.equal((await get(backups)).retention.days,null);
  assert(initial.enabled && !initial.offsite && initial.driver === "s3" && initial.freeBytes > 0);
  const manifest = await (await request(transfer, 200, undefined, receiver)).json();
  assert.deepEqual(manifest, initial.portable);
  const encrypted = await request(transfer + "/" + id, 200, undefined, receiver);
  assert.equal(encrypted.headers.get("cache-control"), "no-store");
  const bytes = Buffer.from(await encrypted.arrayBuffer());
  assert.equal(bytes.length, manifest.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest.sha256);
  assert(bytes.toString("ascii", 0, 24).startsWith("age-encryption.org/v1\n"));
  await request(transfer, 200, { id, sha256: manifest.sha256 }, receiver);
  assert((await get(backups)).offsite);
  await request(backups, 400, { action: "restore", snapshot: id });
  for (const action of ["verify", "restore"]) {
    const command = { action, snapshot: id, ...(action === "restore" ? { confirm: id } : {}) };
    const job = await (await request(backups, 202, command)).json();
    const state = await poll(s => s.job?.id === job.id && ["succeeded", "failed"].includes(s.job.state));
    assert.equal(state.job.state, "succeeded", action + " failed: " + state.job.error);
    assert.equal(state.job.snapshot, id);
    assert(state.snapshots[0].verified);
    assert.equal(state.snapshots[0].restored, action === "restore");
  }
  await request(backups, 409, { action: "restore", snapshot: id, confirm: id });
  assert.equal((await usage()).versions, 1); // Project created after the snapshot is still live.
}

try {
  const config = JSON.parse(compose("config", "--format", "json"));
  for (const service of Object.values(config.services)) assert(!service.ports?.length);
  assert(config.networks.objects.internal);
  assert.deepEqual(Object.keys(config.services["nni-rustfs"].networks), ["objects"]);
  assert(!config.services.app.volumes.some(v => v.target === "/backups"));
  for (const service of [config.services.app, config.services.backup]) {
    assert.equal(service.environment.CDE_STORAGE, "s3");
    assert(!Object.values(service.environment).includes(env.NNI_RUSTFS_ROOT_SECRET));
  }
  for (const key of ["CDE_PUBLIC_URL", "CDE_WEB_URL"])
    assert.equal(config.services.app.environment[key], env.CDE_PUBLIC_URL);
  compose("run", "--rm", "--no-deps", "--pull", "never", "app", "sh", "-ec",
    "mkdir -p /data/storage && printf old-file > /data/storage/legacy");
  compose("up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "140");
  const security = compose("exec", "-T", "app", "node", "-e",
    "fetch('http://127.0.0.1:8080/.well-known/security.txt').then(r=>r.text()).then(console.log)");
  assert(security.includes("Canonical: " + env.CDE_PUBLIC_URL + "/.well-known/security.txt"));
  const id = backup("health");
  assert.match(id, /^\d{8}T\d{6}Z$/);
  assert(backup("verify").endsWith(id));
  assert.equal(editFixture("tar -xOf /backups/" + id + "/storage.tar storage/legacy"), "old-file");
  compose("exec", "-T", "-e", "NNI_TEST_RECEIVER", "app", "node", "--input-type=module", "-e",
    "await (" + exerciseStorage.toString() + ")(" + JSON.stringify(id) + ")");
  const recovery = "/backups/.recovery/" + id;
  assert.equal(editFixture("cat " + recovery + "/storage/legacy"), "old-file");
  editFixture("test -s " + recovery + "/pgdata/PG_VERSION && test ! -f " + recovery + "/pgdata/postmaster.pid");
  console.log("PASS admin access, live quota, encrypted transfer, verification and isolated PostgreSQL/RustFS recovery");
  const objectTest = (code) => compose("exec", "-T", "app", "node", "--input-type=module", "-e",
    "import {openStorage} from './apps/server/dist/core/platform/storage-config.js';" +
    "import {readAllStored} from './apps/server/dist/core/platform/object-storage.js';" +
    "const target=await openStorage('/data',process.env,{cache:false});" + code);
  assert.equal(objectTest("console.log((await readAllStored(target,'legacy')).toString());"), "old-file");
  compose("exec", "-T", "app", "sh", "-ec", "test -s /data/storage/legacy");
  objectTest("await target.remove('legacy');");
  compose("exec", "-T", "app", "node", "/app/nni-storage.mjs");
  assert.equal(objectTest("console.log(await target.backend.head(target.prefix+'legacy'));"), "null");
  assert.throws(() => compose("exec", "-T", "-e", "CDE_S3_STORAGE_ID=" + hex(16), "app", "node", "/app/nni-storage.mjs"),
    /Unexpected local storage identity/);
  objectTest("await target.remove('.nni-storage-id');");
  assert.throws(() => compose("exec", "-T", "app", "node", "/app/nni-storage.mjs"), /Active RustFS marker missing/);
  console.log("PASS RustFS migration, verified archive, retained originals and no re-import after deletion");
  console.log("PASS private ports, HTTPS links, scheduled database and file backup", id);
  // Stream the same three files over a local Docker pipe instead of SSH for this test.
  async function* read(sample, item) {
    if (!sample) yield Buffer.from(backup("health"));
    else yield execFileSync("docker", ["compose", "-p", name, "-f", "docker-compose.dokploy.yml",
      "-f", override, "exec", "-T", "backup", "cat", "/backups/" + sample + "/" + item],
      { env, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  }
  const offsite = join(temp, "copy");
  assert.throws(() => sshReader({host: "-bad", container: "cde"}), /Check NNI/);
  assert.throws(() => sshReader({host: "example.invalid", container: "bad name"}), /Check NNI/);
  assert.deepEqual(await pull(offsite, read), { id, status: "copied and verified" });
  assert.equal((await pull(offsite, read)).status, "already verified");
  writeFileSync(join(offsite, id, "storage.tar"), "changed");
  await assert.rejects(pull(offsite, read), /Checksum mismatch/);
  console.log("PASS verified copy, repeat and refusal to overwrite changed local data");
  editFixture("mkdir /backups/.20991231T000000Z.pending");
  assert.equal(backup("health"), id);
  editFixture("touch -t 202001010000 /backups/" + id + "/SHA256SUMS");
  assert.throws(() => backup("health"), /over 30 hours/);
  editFixture("cd /backups/" + id + "; touch SHA256SUMS; printf x >>storage.tar");
  assert.throws(() => backup("verify"), /match|FAILED|checksum/i);
  await assert.rejects(pull(join(temp, "damaged"), read), /Checksum mismatch/);
  editFixture("cd /backups/" + id + "; : >db.dump");
  assert.throws(() => backup("health"), /Missing or empty/);
  console.log("PASS unfinished, stale, corrupt and empty snapshot checks");
} finally {
  try { compose("down", "--volumes", "--timeout", "5"); }
  finally { rmSync(temp, { recursive: true, force: true }); }
}
