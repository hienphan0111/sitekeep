import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../../src/app/build-app.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, fileVersions, users, works } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { signUpload } from "../../src/works/intake-upload.js";

const base = "/admin/storage/projects";
const password = "Test-1234567";
const secretKey = randomBytes(32);
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
let admin: string;
let member: string;

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, cookie = admin) =>
  app.inject({ method, url: "/api/v1" + url, headers: { cookie, "x-sitekeep-language": "vi" }, payload });

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "nni-quota-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(dataDir);
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey });
  const passwordHash = await hashPassword(password);
  await handle.db.insert(users).values([
    { email: "admin@quota.test", name: "Admin", passwordHash, isAdmin: true },
    { email: "member@quota.test", name: "Member", passwordHash, isAdmin: false },
  ]);
  admin = await login("admin@quota.test");
  member = await login("member@quota.test");
});

afterAll(async () => {
  await app?.close();
  await handle?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function project(code: string) {
  const result = await call("POST", "/projects", { code, name: code });
  expect(result.statusCode, result.body).toBe(200);
  const { id, rootFolderId } = result.json();
  const root = (await call("GET", `/projects/${id}/folders/${rootFolderId}/contents`)).json();
  const folderId = root.folders[0].id;
  return {
    id, folderId,
    usage: async () => {
      const res = await call("GET", base);
      expect(res.statusCode, res.body).toBe(200);
      return res.json().projects.find((row: { id: string }) => row.id === id);
    },
    limit: (limitBytes: unknown) => call("PUT", base + "/" + id, { limitBytes }),
    upload: async (name: string, content: string) => {
      const form = new FormData();
      form.append("file", new Blob([content]), name);
      const req = new Request("http://test", { method: "POST", body: form });
      return app.inject({
        method: "POST", url: `/api/v1/projects/${id}/folders/${folderId}/files`,
        headers: { cookie: admin, "content-type": req.headers.get("content-type")!, "x-sitekeep-language": "vi" },
        payload: Buffer.from(await req.arrayBuffer()),
      });
    },
  };
}

it("requires instance administration, validates quota changes and audits the old and new limits", async () => {
  const p = await project("AUTH");
  expect((await call("GET", base, undefined, member)).statusCode).toBe(403);
  expect((await call("PUT", base + "/" + p.id, { limitBytes: 9 }, member)).statusCode).toBe(403);
  expect((await call("PUT", base + "/" + randomUUID(), { limitBytes: 9 })).statusCode).toBe(404);
  expect((await call("PUT", base + "/bad", { limitBytes: 9 })).statusCode).toBe(400);
  for (const bad of [undefined, "1", 0, -1, 1.1, 2 ** 53]) expect((await p.limit(bad)).statusCode).toBe(400);
  expect(await p.usage()).toEqual({ id: p.id, name: "AUTH", bytes: 0, versions: 0, limitBytes: null });
  const big = 8 * 1024 ** 3;
  expect((await p.limit(big)).json()).toEqual({ ok: true });
  expect((await p.usage()).limitBytes).toBe(big);
  expect((await p.limit(null)).json()).toEqual({ ok: true });
  expect((await p.usage()).limitBytes).toBeNull();
  const events = await handle.db.select().from(auditLog).where(eq(auditLog.action, "project.storage_limit_changed"));
  expect(events).toHaveLength(2);
  expect(events).toContainEqual(expect.objectContaining({
    projectId: p.id, targetId: p.id, details: { previousLimitBytes: big, limitBytes: null },
  }));
});

it("keeps every retained version charged through soft deletion, then releases usage on purge", async () => {
  const p = await project("KEEP");
  const first = await p.upload("a.txt", "abcd");
  expect(first.statusCode, first.body).toBe(200);
  const { fileId } = first.json().results[0];
  expect((await p.limit(7)).statusCode).toBe(200);
  expect((await p.upload("a.txt", "abc")).statusCode).toBe(200);
  const rejected = await p.upload("a.txt", "x");
  expect(rejected.statusCode).toBe(400);
  expect(rejected.json().results[0].errors[0]).toContain("hạn mức");
  expect(readdirSync(path.join(dataDir, "projects", p.id, "files"))).toHaveLength(2);
  const copy = await call("POST", `/projects/${p.id}/files/${fileId}/copy`, { folderId: p.folderId, name: "b.txt" });
  expect(copy.statusCode, copy.body).toBe(409);
  expect(copy.json().error).toBe("project_storage_limit");
  expect((await call("DELETE", `/projects/${p.id}/files/${fileId}`)).statusCode).toBeLessThan(300);
  expect(await p.usage()).toMatchObject({ bytes: 7, versions: 2, limitBytes: 7 });
  expect((await p.upload("c.txt", "x")).statusCode).toBe(400);
  expect((await call("DELETE", `/projects/${p.id}/trash/files/${fileId}`)).statusCode).toBeLessThan(300);
  expect(await p.usage()).toMatchObject({ bytes: 0, versions: 0 });
  expect((await p.upload("d.txt", "abcdefg")).statusCode).toBe(200);
});

it("rejects direct over-limit inserts and size increases without touching existing data or other projects", async () => {
  const p = await project("LOWER");
  const other = await project("OTHER");
  const { fileId } = (await p.upload("a.txt", "abc")).json().results[0];
  expect((await p.limit(2)).statusCode).toBe(200);
  expect((await p.upload("b.txt", "x")).statusCode).toBe(400);
  expect((await other.upload("b.txt", "abc")).statusCode).toBe(200);
  await expect(handle.db.insert(fileVersions).values({ fileId, version: 2, storageKey: "never", size: 1, sha256: "x" }))
    .rejects.toMatchObject({ cause: { code: "NQ001" } });
  await expect(handle.db.update(fileVersions).set({ size: 4 }).where(eq(fileVersions.fileId, fileId)))
    .rejects.toMatchObject({ cause: { code: "NQ001" } });
  expect(await p.usage()).toMatchObject({ bytes: 3, versions: 1, limitBytes: 2 });
  expect((await p.limit(null)).statusCode).toBe(200);
  expect((await p.upload("b.txt", "x")).statusCode).toBe(200);
  expect(await p.usage()).toMatchObject({ bytes: 4, versions: 2, limitBytes: null });
});

it("rolls back work creation when its source cannot fit, allowing the draft to be retried", async () => {
  const p = await project("STAGED");
  const [user] = await handle.db.select().from(users).where(eq(users.email, "admin@quota.test"));
  const staged = await new LocalStorage(dataDir).putBytes(Buffer.from("abc"), `projects/${p.id}/files`);
  const sourceUploadId = signUpload(secretKey, {
    projectId: p.id, userId: user!.id, name: "source.txt", obj: staged, expiresAt: Date.now() + 60000,
  });
  const create = () => call("POST", `/projects/${p.id}/works`, {
    typeKey: "transmittal", title: "Source", fields: { amac: "onay" }, sourceUploadId,
  });
  const list = () => handle.db.select().from(works).where(eq(works.projectId, p.id));
  await p.limit(2);
  const rejected = await create();
  expect(rejected.statusCode, rejected.body).toBe(409);
  expect(await list()).toHaveLength(0);
  await p.limit(3);
  const accepted = await create();
  expect(accepted.statusCode, accepted.body).toBe(200);
  expect(await list()).toHaveLength(1);
  expect(await p.usage()).toMatchObject({ bytes: 3, versions: 1 });
});
