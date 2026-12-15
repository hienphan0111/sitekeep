/**
 * "Who can see this file?" names the built-in folders in the reader's language (an English reader saw
 * "inherited from folder 'Proje Dosyaları'"); stored names are not changed.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { eq } from "drizzle-orm";
import { folders, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-wcs-lang-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

/** A client that speaks `language` (the web app's language header). */
function api(cookie: string, language: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({
      method: method as "GET",
      url: `/api/v1${url}`,
      headers: { cookie, "x-sitekeep-language": language },
      payload: payload as object,
    });
    return { status: res.statusCode, body: res.body && res.headers["content-type"]?.toString().includes("json") ? res.json() : null };
  };
  return { get: (u: string) => call("GET", u), post: (u: string, p?: unknown) => call("POST", u, p ?? {}), put: (u: string, p: unknown) => call("PUT", u, p) };
}

describe("who can see: built-in folders in the reader's language", () => {
  it("explains an inherited grant from the root as 'Project Files' to an English reader of a Turkish project", async () => {
    const cookie = await login("admin@7d.test");
    const tr = api(cookie, "tr");
    const en = api(cookie, "en");
    const p = await tr.post("/projects", { code: "WL", name: "Kök klasör" });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const pid = p.body.id as string;
    const root = p.body.rootFolderId as string;
    const company = (await tr.post("/companies", { name: "Kök Firma" })).body.id as string;
    await handle.db.insert(users).values({ email: "reader@7d.test", name: "Reader", passwordHash: await hashPassword(PW), companyId: company });
    expect((await tr.post(`/projects/${pid}/members`, { email: "reader@7d.test" })).status).toBe(200);
    const grant = await tr.put(`/projects/${pid}/folders/${root}/permissions`, { entries: [{ subjectType: "company", subjectId: company, level: "view" }] });
    expect(grant.status, JSON.stringify(grant.body)).toBe(200);
    const sub = (await tr.post(`/projects/${pid}/folders`, { parentId: root, name: "Plans" })).body.id as string;
    const reasonOf = async (who: ReturnType<typeof api>) => {
      const r = await who.get(`/projects/${pid}/folders/${sub}/who-can-see`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const entry = r.body.entries.find((e: { name: string }) => e.name === "Reader");
      return { path: r.body.folderPath as string, reason: entry.reasons.find((x: { via: string }) => x.via === "company") };
    };
    // Stored in Turkish (created by a Turkish writer): the data stays, each reader sees their language.
    const [stored] = await handle.db.select().from(folders).where(eq(folders.id, root));
    expect(stored!.name).toBe("Proje Dosyaları");
    const shown = await reasonOf(en);
    expect(shown.reason).toMatchObject({ folderName: "Project Files", inherited: true });
    expect(shown.path).toBe("Project Files / Plans");
    expect((await reasonOf(tr)).reason).toMatchObject({ folderName: "Proje Dosyaları", inherited: true });
    // A new project of an English writer gets the English name.
    const p2 = await en.post("/projects", { code: "WL2", name: "Root" });
    const [row] = await handle.db.select().from(folders).where(eq(folders.id, p2.body.rootFolderId));
    expect(row!.name).toBe("Project Files");
  });
});
