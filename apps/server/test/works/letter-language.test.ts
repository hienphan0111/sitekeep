/**
 * Language of a new official letter (docs/features/CORRESPONDENCE.md#language): a letter created
 * without a language is in the writer's language, never silently Turkish; letter parts sent outside
 * `letter` are refused instead of being dropped (an API letter came out Turkish and empty).
 */
import { hasManage } from "../helpers/modules.js"; // letters need Manage
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-letterlang-"));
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

describe.skipIf(!hasManage)("language of a new letter", () => {
  let en: ReturnType<typeof api>;
  let tr: ReturnType<typeof api>;
  let pid: string;
  let other: string;

  it("sets up a project", async () => {
    const cookie = await login("admin@7d.test");
    en = api(cookie, "en");
    tr = api(cookie, "tr");
    other = (await en.post("/companies", { name: "Recipient Ltd" })).body.id;
    pid = (await en.post("/projects", { code: "LL", name: "Letters" })).body.id;
    expect((await en.post(`/projects/${pid}/companies`, { companyId: other })).status).toBe(200);
  });

  const create = (who: ReturnType<typeof api>, body: Record<string, unknown>) =>
    who.post(`/projects/${pid}/works`, { typeKey: "giden-yazi", title: "Site handover", toCompanyIds: [other], ...body });

  it("follows the writer's language when none is given (web app and API)", async () => {
    const a = await create(en, {});
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.letter.data.language).toBe("en");
    const b = await create(en, { letter: { body: "Please find attached the handover documents." } });
    expect(b.body.letter.data).toMatchObject({ language: "en", body: "Please find attached the handover documents." });
    // Turkish projects keep working: a Turkish writer gets a Turkish letter.
    expect((await create(tr, {})).body.letter.data.language).toBe("tr");
    // An explicit language wins; a second language equal to the default keeps Turkish as the main one.
    expect((await create(en, { letter: { language: "de" } })).body.letter.data.language).toBe("de");
    expect((await create(en, { letter: { secondaryLanguage: "en" } })).body.letter.data).toMatchObject({ language: "tr", secondaryLanguage: "en" });
  });

  it("refuses letter parts outside `letter` instead of dropping them", async () => {
    const r = await create(en, { body: "Lost text", language: "en" });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("body, language");
  });

  it("sends an English letter without asking for an English translation", async () => {
    const w = await create(en, { letter: { body: "Dear Sirs" } });
    const sent = await en.post(`/projects/${pid}/works/${w.body.id}/send`, { channel: "cde" });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    // English with a Turkish second language: Turkish is the main text, the English one is needed.
    const bi = await create(en, { letter: { language: "en", secondaryLanguage: "tr", body: "Sayın ilgili" } });
    const refused = await en.post(`/projects/${pid}/works/${bi.body.id}/send`, { channel: "cde" });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toContain("English");
  });

  it("previews the letter PDF", async () => {
    const w = await create(en, { letter: { body: "Dear Sirs" } });
    const res = await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/works/${w.body.id}/letter.pdf` , headers: { cookie: await login("admin@7d.test") } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
