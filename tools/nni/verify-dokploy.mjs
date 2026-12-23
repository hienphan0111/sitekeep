// Exercise the VPS stack under a random project name, without opening host ports.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { pull, sshReader } from "./pull-backup.mjs";

const hex = n => randomBytes(n).toString("hex");
const name = "nni-dokploy-test-" + hex(6);
const temp = mkdtempSync(join(tmpdir(), name));
const override = join(temp, "test.yml");
const env = {
  ...process.env, POSTGRES_PASSWORD: hex(24), ADMIN_EMAIL: "qa@example.invalid",
  ADMIN_PASSWORD: "Qa3!" + hex(22), CDE_SECRET_KEY: hex(32),
  CDE_PUBLIC_URL: "https://nni.example.invalid",
  NNI_STORAGE_ID: hex(16),
  NNI_RUSTFS_ROOT_KEY: hex(10).toUpperCase(), NNI_RUSTFS_ROOT_SECRET: hex(24),
  NNI_FILES_ACCESS_KEY: hex(10).toUpperCase(), NNI_FILES_SECRET_KEY: hex(24),
  NNI_BACKUP_ACCESS_KEY: hex(10).toUpperCase(), NNI_BACKUP_SECRET_KEY: hex(24),
  NNI_BACKUP_IMAGE: process.env.NNI_BACKUP_IMAGE || "nni-cde:backup-rustfs-acceptance",
  NNI_IMAGE: process.env.NNI_IMAGE || "nni-cde:community",
};
writeFileSync(override, 'services:\n  app:\n    image: ${NNI_IMAGE}\n  backup:\n    image: ${NNI_BACKUP_IMAGE}\n    healthcheck:\n      interval: 2s\n');
const compose = (...args) => execFileSync("docker", [
  "compose", "-p", name, "-f", "docker-compose.dokploy.yml", "-f", override, ...args,
], { encoding: "utf8", env, timeout: 180000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const backup = (...args) => compose("exec", "-T", "backup", "sh", "/ops/backup.sh", ...args);
const editFixture = script => compose("exec", "-T", "backup", "sh", "-ec", script);
try {
  const config = JSON.parse(compose("config", "--format", "json"));
  for (const service of Object.values(config.services)) assert(!service.ports?.length);
  assert(config.networks.objects.internal);
  assert.deepEqual(Object.keys(config.services["nni-rustfs"].networks), ["objects"]);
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
