// Mounted at /app/nni-storage.mjs. Runs after IAM setup, before the HTTP process starts.
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { openStorage } from "./apps/server/dist/core/platform/storage-config.js";
import { migrateToObjectStorage, readManifest } from "./apps/server/dist/core/platform/storage-migrate.js";
import { LocalStorage, assertKey } from "./apps/server/dist/core/platform/storage.js";
import { readAllStored } from "./apps/server/dist/core/platform/object-storage.js";

const env = process.env;
const dir = env.DATA_DIR;
const id = env.CDE_S3_STORAGE_ID;
const marker = ".nni-storage-id";
const state = join(dir, "nni-rustfs.json");
const root = join(dir, "storage");

function requireState(ok, message) {
  if (!ok) throw new Error(message);
}

// Migration must not interpret an unreadable directory as an empty one.
class Source extends LocalStorage {
  async *list() {
    const dirs = [""];
    while (dirs.length) {
      const prefix = dirs.pop();
      for (const item of await readdir(join(root, prefix), { withFileTypes: true })) {
        const key = prefix + item.name;
        assertKey(key);
        requireState(key !== marker && !item.isSymbolicLink(), "Unexpected reserved entry in local storage.");
        if (item.isDirectory()) dirs.push(key + "/");
        else {
          requireState(item.isFile() && !key.endsWith(".part"), "Incomplete or unsupported local file. Inspect before migration.");
          yield { key, size: (await lstat(this.localPath(key))).size };
        }
      }
    }
  }
}

async function save(status) {
  const tmp = state + "." + randomUUID();
  await writeFile(tmp, JSON.stringify({ id, status }), { mode: 0o600, flag: "wx" });
  await rename(tmp, state);
}

async function start() {
  requireState(env.CDE_STORAGE === "s3" && /^[a-f0-9]{32}$/.test(id || ""), "Invalid RustFS configuration.");
  const record = await readFile(state, "utf8").then(JSON.parse).catch(err => {
    if (err.code !== "ENOENT") throw err;
    return null;
  });
  if (record) requireState(record.id === id && ["copying", "active"].includes(record.status), "Unexpected local storage identity.");
  const target = await openStorage(dir, env, { cache: false });
  const remote = await target.backend.head(target.prefix + marker);
  if (remote) {
    requireState(remote.size === id.length && (await readAllStored(target, marker)).toString() === id, "RustFS identity mismatch.");
    // After activation, the local tree is historical. Never resurrect a deleted object on restart.
    if (record?.status !== "active") await save("active");
    console.log("RustFS identity verified. Local migration skipped.");
    return;
  }
  requireState(record?.status !== "active", "Active RustFS marker missing. Refusing to replace live data with the old volume.");
  if (!record) {
    for await (const _ of target.list("")) throw new Error("The new RustFS prefix must be empty.");
  }

  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const initialized = (await db.query("SELECT to_regclass('public.file_versions') IS NOT NULL AS present")).rows[0].present;
    if (!initialized) await mkdir(root, { recursive: true });
    requireState((await lstat(root)).isDirectory(), "Missing local storage volume.");
    if (!record) await save("copying");
    // Each retry hashes the source and reads back even the already-copied objects.
    const manifestPath = join(dir, "nni-migration-" + randomUUID() + ".jsonl");
    const report = await migrateToObjectStorage({
      source: new Source(root), target, manifestPath, verify: "sha256", concurrency: 2,
    });
    requireState(!report.failed.length, "RustFS SHA-256 verification failed for " + report.failed.length + " objects.");
    const files = await readManifest(manifestPath);
    requireState(files.size === report.files, "Incomplete storage migration manifest.");
    const rows = initialized ? (await db.query("SELECT storage_key, size, sha256 FROM public.file_versions")).rows : [];
    for (const row of rows) {
      const object = files.get(row.storage_key);
      requireState(object && object.size === Number(row.size) && object.sha256 === row.sha256,
        "A PostgreSQL file version does not match local storage. No switch performed.");
    }
    await target.backend.putSmall(target.prefix + marker, Buffer.from(id));
    requireState((await readAllStored(target, marker)).toString() === id, "RustFS marker verification failed.");
    await save("active");
    console.log(`RustFS migration verified: ${files.size} objects, ${report.bytes} bytes, ${rows.length} document versions. Originals retained.`);
  } finally {
    await db.end();
  }
}

start().catch(error => {
  let message = String(error.message || error);
  for (const key of ["CDE_S3_SECRET_ACCESS_KEY", "CDE_S3_ACCESS_KEY_ID", "DATABASE_URL"])
    if (env[key]) message = message.replaceAll(env[key], "[hidden]");
  console.error("NNI-CDE storage check failed:", message);
  process.exitCode = 1;
});
