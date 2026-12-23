// Build locally with docker build -f tools/nni/backup.Dockerfile -t nni-cde:backup-rustfs-acceptance tools/nni
// Only disposable containers, anonymous volumes and an internal network. No host ports.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const hex = size => randomBytes(size).toString("hex");
const network = "backup-lab-" + hex(8);
const containers = [];
const keys = { RUSTFS_ACCESS_KEY: hex(10), RUSTFS_SECRET_KEY: hex(20) };
const postgres = { POSTGRES_PASSWORD: hex(24), POSTGRES_DB: "cde", POSTGRES_USER: "cde" };
const cfg = {
  PGHOST: "db", PGDATABASE: "cde", PGUSER: "cde", PGPASSWORD: postgres.POSTGRES_PASSWORD,
  CDE_STORAGE: "s3", CDE_S3_BUCKET: "nni-test", CDE_S3_REGION: "us-east-1", CDE_S3_PREFIX: "nni",
  CDE_S3_ENDPOINT: "http://objects:9000", CDE_S3_STORAGE_ID: hex(16),
  CDE_S3_ACCESS_KEY_ID: keys.RUSTFS_ACCESS_KEY, CDE_S3_SECRET_ACCESS_KEY: keys.RUSTFS_SECRET_KEY,
};
function docker(args, env = {}, input = "") {
  return execFileSync("docker", args, { encoding: "utf8", input, windowsHide: true, timeout: 90000,
    env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] }).trim();
}
const flags = env => Object.keys(env).flatMap(key => ["-e", key]);
function start(alias, image, env, ...command) {
  const id = docker(["run", "-d", "--pull=never", "--network", network, "--network-alias", alias,
    ...flags(env), image, ...command], env);
  containers.push(id);
  return id;
}

docker(["network", "create", "--internal", network]);
try {
  start("objects", process.env.NNI_RUSTFS_IMAGE || "rustfs/rustfs:1.1.0", keys);
  start("db", "postgres:17-alpine", postgres);
  const id = start("backup", process.env.NNI_BACKUP_IMAGE || "nni-cde:backup-rustfs-acceptance", cfg, "sleep", "600");
  const run = (cmd, env = {}, input = "") => docker(["exec", "-i", ...flags(env), id, ...cmd], env, input);
  const backup = (cmd, env) => run(["sh", "/backup.sh", ...cmd.split(" ")], env);
  const sql = query => run(["psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-c", query]);
  const seed = {
    RCLONE_CONFIG: "/dev/null", RCLONE_CONFIG_NNI_TYPE: "s3", RCLONE_CONFIG_NNI_PROVIDER: "Other",
    RCLONE_CONFIG_NNI_ENDPOINT: cfg.CDE_S3_ENDPOINT, RCLONE_CONFIG_NNI_REGION: cfg.CDE_S3_REGION,
    RCLONE_CONFIG_NNI_ACCESS_KEY_ID: keys.RUSTFS_ACCESS_KEY, RCLONE_CONFIG_NNI_SECRET_ACCESS_KEY: keys.RUSTFS_SECRET_KEY,
  };
  const put = (key, data) => run(["rclone", "rcat", "nni:nni-test/" + key], seed, data);
  run(["mkdir", "/backups", "/restore"]);
  docker(["cp", "tools/nni/backup.sh", id + ":/backup.sh"]);
  for (let attempt = 0; ; attempt++) {
    try {
      sql("SELECT 1");
      run(["rclone", "mkdir", "nni:nni-test", "--retries", "1", "--low-level-retries", "1"], seed);
      break;
    } catch (e) {
      if (attempt > 20) throw e;
      await sleep(1000);
    }
  }
  sql("CREATE TABLE file_versions (storage_key text NOT NULL, sha256 text NOT NULL)");
  put("nni/.nni-storage-id", cfg.CDE_S3_STORAGE_ID);
  put("unrelated/object", "excluded");
  const empty = backup("once");
  const contents = code => run(["tar", "-tf", "/backups/" + code + "/storage.tar"]);
  assert.equal(contents(empty), "storage/");
  assert.equal(backup("health"), empty);
  console.log("PASS empty database, correct marker, unrelated prefix excluded");

  const key = "projects/000001/files/01-fixture";
  const bytes = Buffer.from("sample IFC data\n");
  const sha = createHash("sha256").update(bytes).digest("hex");
  sql("INSERT INTO file_versions VALUES ('" + key + "','" + sha + "')");
  await sleep(1100);
  assert.throws(() => backup("once", { CDE_S3_STORAGE_ID: hex(16) }), /Wrong S3 storage identity/);
  assert.throws(() => backup("once", { CDE_S3_PREFIX: "wrong" }), /S3 storage identity/);
  assert.throws(() => backup("once"), /Missing or invalid S3 file version/);
  put("nni/" + key, Buffer.alloc(bytes.length));
  assert.throws(() => backup("once"), /Missing or invalid S3 file version/);
  assert.equal(run(["ls", "-A", "/backups"]), empty);
  console.log("PASS wrong identity, missing prefix, missing and corrupt versions rejected");

  put("nni/" + key, bytes);
  const full = backup("once");
  assert.equal(backup("health"), full);
  assert.ok(backup("verify").endsWith(full));
  assert.ok(contents(full).includes(key));
  assert(!contents(full).includes(".nni-storage-id"));
  assert(!contents(full).includes("unrelated"));
  sql("CREATE DATABASE restored");
  backup("restore " + full, { PGDATABASE: "restored" });
  assert.equal(run(["psql", "-XAt", "-c", "SELECT sha256 FROM file_versions"], { PGDATABASE: "restored" }), sha);
  assert.equal(run(["sha256sum", "/restore/storage/" + key]).split(" ")[0], sha);
  assert.equal(run(["stat", "-c", "%u", "/restore/storage/" + key]), "1000");
  console.log("PASS verified PostgreSQL and RustFS snapshot restored to empty local storage");
} finally {
  for (const id of containers.reverse()) docker(["rm", "-f", "-v", id]);
  docker(["network", "rm", network]);
}
