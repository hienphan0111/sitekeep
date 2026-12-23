// Run with Node 22+ and local images only. Each run owns its internal Docker
// network and anonymous volumes. No published ports, bind mounts or real keys.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const hex = n => randomBytes(n).toString("hex");
const network = "nni-rustfs-lab-" + hex(8);
const image = process.env.NNI_IMAGE || "nni-cde:internal-qa-19650";
const rustfs = process.env.NNI_RUSTFS_IMAGE || "rustfs/rustfs:1.1.0";
const keys = { RUSTFS_ACCESS_KEY: hex(10), RUSTFS_SECRET_KEY: hex(20) };
const db = { POSTGRES_PASSWORD: hex(20), POSTGRES_DB: "cde", POSTGRES_USER: "cde" };
const app = {
  ADMIN_EMAIL: "tester@example.invalid", ADMIN_PASSWORD: "Lab9!" + hex(24),
  ADMIN_MUST_CHANGE_PASSWORD: "0", CDE_SECRET_KEY: hex(32), CDE_DEFAULT_LANGUAGE: "vi",
  DATABASE_URL: "postgres://cde:" + db.POSTGRES_PASSWORD + "@db:5432/cde",
  CDE_STORAGE: "local", DATA_DIR: "/data",
};
const s3 = {
  CDE_STORAGE: "s3", CDE_S3_BUCKET: "nni-lab", CDE_S3_PREFIX: "qa",
  CDE_S3_ENDPOINT: "http://objects:9000", CDE_S3_FORCE_PATH_STYLE: "1", CDE_S3_REGION: "us-east-1",
  CDE_S3_ACCESS_KEY_ID: keys.RUSTFS_ACCESS_KEY, CDE_S3_SECRET_ACCESS_KEY: keys.RUSTFS_SECRET_KEY,
  CDE_STORAGE_CACHE_GB: "0", CDE_S3_PART_SIZE_MB: "5",
};
const containers = [];
function docker(args, env = {}, input = "") {
  return execFileSync("docker", args, {
    env: { ...process.env, ...env }, input, encoding: "utf8", windowsHide: true,
    timeout: 180000, stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}
const flags = env => Object.keys(env).flatMap(k => ["-e", k]);
function launch(alias, serviceImage, env, dataFrom) {
  const id = docker(["run", "--pull=never", "--network", network, "--network-alias", alias,
    "-d", ...flags(env), ...(dataFrom ? ["--volumes-from", dataFrom] : []), serviceImage], env);
  containers.push(id);
  return id;
}
function tool(volume, ...args) {
  return docker(["run", "--pull=never", "--rm", "--network", network, "--volumes-from", volume,
    ...flags(s3), image, "node", "apps/server/dist/scripts/storage.js", ...args], s3);
}
function nodeIn(id, fn, ...args) {
  const src = "await (" + fn.toString() + ")(..." + JSON.stringify(args) + ");";
  return docker(["exec", "-i", id, "node", "--input-type=module", "-"], {}, src);
}
const stop = id => docker(["stop", "-t", "10", id]);
async function ready(id, ...cmd) {
  for (let i = 0; ; i++) {
    try { docker(["exec", id, ...cmd]); return; }
    catch (e) { if (i >= 60) throw e; await sleep(500); }
  }
}
const rustReady = id => ready(id, "curl", "-fsS", "--max-time", "3", "http://127.0.0.1:9000/health/ready");

// Runs inside the test image. The client always uses this lab's S3 endpoint.
async function inspectBucket(create, expectedHashes) {
  const { S3Client, CreateBucketCommand, GetObjectCommand, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const { createHash } = await import("node:crypto");
  const { default: assert } = await import("node:assert/strict");
  const e = process.env;
  const client = new S3Client({
    endpoint: e.CDE_S3_ENDPOINT, region: e.CDE_S3_REGION, forcePathStyle: true,
    credentials: { accessKeyId: e.CDE_S3_ACCESS_KEY_ID, secretAccessKey: e.CDE_S3_SECRET_ACCESS_KEY },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  const Bucket = e.CDE_S3_BUCKET;
  if (create) await client.send(new CreateBucketCommand({ Bucket }));
  const { Contents = [], IsTruncated } = await client.send(new ListObjectsV2Command({ Bucket }));
  assert(!IsTruncated);
  if (create) assert.equal(Contents.length, 0);
  const hashes = new Set();
  let multipart = false;
  for (const { Key, ETag } of Contents) {
    assert(Key.startsWith(e.CDE_S3_PREFIX + "/"));
    const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
    const hash = createHash("sha256");
    for await (const chunk of Body) hash.update(chunk);
    const digest = hash.digest("hex");
    hashes.add(digest);
    if (digest === expectedHashes[1] && /-2"?$/.test(ETag)) multipart = true;
  }
  for (const sha of expectedHashes) assert(hashes.has(sha), "A version is missing from RustFS");
  if (expectedHashes.length > 1) assert(multipart, "IFC V2 did not use a two-part upload");
  console.log(Contents.length);
}

// Test the same API used by Publisher. Returning only IDs and digests keeps the
// administrator session inside the container and out of logs and CLI arguments.
async function checkVersions(state, fixture) {
  const { default: assert } = await import("node:assert/strict");
  const { createHash } = await import("node:crypto");
  const { setTimeout: delay } = await import("node:timers/promises");
  const hash = data => createHash("sha256").update(data).digest("hex");
  const root = "http://127.0.0.1:8080/api/v1";
  for (let i = 0; i < 120; i++) {
    if (await fetch(root + "/health").then(r => r.ok, () => false)) break;
    await delay(500);
  }
  const login = await fetch(root + "/auth/login", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().find(c => c.startsWith("cde_session=")).split(";")[0];
  async function api(path, body) {
    const form = body instanceof FormData;
    const res = await fetch(root + path, { method: body ? "POST" : "GET", redirect: "error",
      headers: { cookie, ...(body && !form ? { "content-type": "application/json" } : {}) },
      body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    assert(res.ok, path + " HTTP " + res.status);
    return path.endsWith("/download") ? Buffer.from(await res.arrayBuffer()) : res.json();
  }
  if (!state) {
    const project = await api("/projects/from-template", { code: "LAB1", name: "RustFS migration sample",
      templateId: "iso19650-vi", language: "vi", slotCompanies: {} });
    const path = "/projects/" + project.id;
    const contents = id => api(path + "/folders/" + id + "/contents");
    const wip = (await contents(project.rootFolderId)).folders.find(f => f.state === "wip");
    const team = (await contents(wip.id)).folders.find(f => f.name === "Đơn vị thiết kế");
    state = { path, folder: team.id, versions: [] };
  }
  const { path, folder, versions } = state;
  if (fixture) {
    // Pad a STEP comment only. The number of IFC elements is unchanged, but
    // version 2 exceeds the lab's 5 MiB S3 part size.
    if (versions.length) fixture = fixture.replace("DATA;", "DATA;\n/*" + "x".repeat(7 * 1024 ** 2) + "*/");
    const bytes = Buffer.from(fixture);
    const form = new FormData();
    form.append("expectedVersionId", versions.at(-1)?.id || "new");
    form.append("file", new Blob([bytes]), "LAB1-TK-ZZ-01-M3-A-0001.ifc");
    const { results: [receipt] } = await api(path + "/folders/" + folder + "/files", form);
    assert(receipt.ok);
    if (state.file) assert.equal(receipt.fileId, state.file);
    state.file = receipt.fileId;
    let version;
    for (let i = 0; i < 90; i++) {
      version = (await api(path + "/files/" + state.file)).latest;
      if (!["pending", "processing"].includes(version.derivativeStatus)) break;
      await delay(500);
    }
    assert.equal(version.derivativeStatus, "ready");
    assert(version.ifcSummary.elementCount >= 3);
    assert.equal(version.id, receipt.versionId);
    assert.equal(version.version, versions.length + 1);
    assert.equal(version.sha256, hash(bytes));
    versions.push({ id: version.id, sha256: version.sha256 });
  }
  for (const v of versions) assert.equal(hash(await api(path + "/versions/" + v.id + "/download")), v.sha256);
  console.log(JSON.stringify(state));
}

const sample = readFileSync(new URL("../../apps/server/test/fixtures/coord-arch.ifc", import.meta.url), "utf8");
const changed = sample.replace("REI60", "REI90");
assert.notEqual(changed, sample);
docker(["network", "create", "--internal", network]);
try {
  const database = launch("db", "postgres:17-alpine", db);
  const objects = launch("objects", rustfs, { ...keys, RUSTFS_CONSOLE_ENABLE: "false" });
  await ready(database, "pg_isready", "-h", "127.0.0.1", "-U", "cde");
  await rustReady(objects);
  const local = launch("local", image, { ...app, ...s3, CDE_STORAGE: "local" });
  const first = JSON.parse(nodeIn(local, checkVersions, null, sample));
  assert.equal(nodeIn(local, inspectBucket, true, []), "0");
  stop(local);
  console.log("PASS local IFC V1 before migration, empty RustFS bucket");
  assert.match(tool(local, "check"), /probe OK/);
  assert.match(tool(local, "migrate", "--dry-run"), /Would copy: [1-9]/);
  assert.match(tool(local, "migrate", "--verify=sha256"), /Copied and verified: [1-9]/);
  assert.match(tool(local, "migrate", "--verify=sha256"), /Copied and verified: 0 /);
  console.log("PASS storage check, SHA-256 migration and idempotent retry");
  const online = launch("online", image, { ...app, ...s3 });
  const second = JSON.parse(nodeIn(online, checkVersions, first, changed));
  const hashes = second.versions.map(v => v.sha256);
  assert.equal(new Set(hashes).size, 2);
  const count = nodeIn(online, inspectBucket, false, hashes);
  console.log("PASS native multipart S3 upload V2, both downloads and direct RustFS reads of", count, "objects");
  stop(online);
  docker(["restart", "-t", "10", objects]);
  await rustReady(objects);
  assert.match(tool(local, "check"), /probe OK/);
  const cold = launch("cold", image, { ...app, ...s3 });
  assert.deepEqual(JSON.parse(nodeIn(cold, checkVersions, second)), second);
  assert.equal(nodeIn(cold, inspectBucket, false, hashes), count);
  stop(cold);
  console.log("PASS RustFS restart, fresh application volume and disabled read cache");
  assert.match(tool(cold, "pull", "/data/storage"), /downloaded [1-9].*failed 0/);
  stop(objects);
  const restored = launch("restored", image, app, cold);
  assert.deepEqual(JSON.parse(nodeIn(restored, checkVersions, second)), second);
  console.log("PASS local recovery of both versions via storage pull with RustFS stopped");
} finally {
  if (containers.length) docker(["rm", "-f", "-v", ...containers.reverse()]);
  docker(["network", "rm", network]);
}
