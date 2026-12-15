// Markup and issue counts per file (#355): the Documents list's Markups / Issues columns, the
// `markups` report dataset, the count fields of `files` and the linked file of `issues`. Drafts count
// only for their author, unreleased review markups never, and only files the caller may see.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ReportRow } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { fileMarkups, reviews, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

const PW = "Sifre-1234567";
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-markup-counts-"));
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

function client(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    upload: async (url: string, name: string, data: string) => {
      const form = new FormData();
      form.append("file", new Blob([data]), name);
      const req = new Request("http://x", { method: "POST", body: form });
      const res = await app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { cookie, "content-type": req.headers.get("content-type")! },
        payload: Buffer.from(await req.arrayBuffer()),
      });
      return { status: res.statusCode, body: res.json() };
    },
  };
}

const rect = { type: "rect", color: "#ff0000", width: 2, from: [10, 10], to: [50, 50] };

describe("markup and issue counts per file", () => {
  let admin: ReturnType<typeof client>;
  let murat: ReturnType<typeof client>;
  let ayse: ReturnType<typeof client>;
  let pid: string;
  let designId: string;
  let secretId: string;
  let fileA: string;
  let versionA: string;
  let markup1: string;
  let issueOpen: number;
  let issueOnSecret: number;

  const P = () => `/projects/${pid}`;
  const query = (c: ReturnType<typeof client>, queries: unknown[]) => c.post(`${P()}/reports/query`, { queries });

  beforeAll(async () => {
    admin = client(await login("admin@7d.test"));
    const firm = (await admin.post("/companies", { name: "Poyraz" })).body.id;
    const muratId = (await admin.post("/users", { email: "murat@p.test", name: "Murat", password: PW, companyId: firm })).body.id;
    const ayseId = (await admin.post("/users", { email: "ayse@p.test", name: "Ayşe", password: PW, companyId: firm })).body.id;
    const p = await admin.post("/projects", { code: "MKC", name: "İşaretleme Sayıları" });
    pid = p.body.id;
    for (const email of ["murat@p.test", "ayse@p.test"]) expect((await admin.post(`${P()}/members`, { email })).status).toBe(200);
    const root = await admin.get(`${P()}/folders/${p.body.rootFolderId}/contents`);
    const wipId = root.body.folders[0].id;
    designId = (await admin.post(`${P()}/folders`, { parentId: wipId, name: "Tasarım" })).body.id;
    secretId = (await admin.post(`${P()}/folders`, { parentId: wipId, name: "Gizli" })).body.id;
    await admin.put(`${P()}/folders/${designId}/permissions`, {
      entries: [
        { subjectType: "user", subjectId: muratId, level: "edit" },
        { subjectType: "user", subjectId: ayseId, level: "edit" },
      ],
    });
    murat = client(await login("murat@p.test"));
    ayse = client(await login("ayse@p.test"));

    const up = await murat.upload(`${P()}/folders/${designId}/files`, "A-101.pdf", "%PDF-1.4 a");
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect((await murat.upload(`${P()}/folders/${designId}/files`, "A-102.pdf", "%PDF-1.4 b")).status).toBe(200);
    const listed = await murat.get(`${P()}/folders/${designId}/contents`);
    const a = listed.body.files.find((f: { name: string }) => f.name === "A-101.pdf");
    fileA = a.id;
    versionA = a.latest.id;

    // Two published markups by Murat; one of them gets an open issue.
    markup1 = (await murat.post(`${P()}/versions/${versionA}/markups`, { page: 1, shapes: [rect], published: true })).body.id;
    expect((await murat.post(`${P()}/versions/${versionA}/markups`, { page: 2, shapes: [rect], published: true })).status).toBe(200);
    const issue = await admin.post(`${P()}/issues`, { title: "Kot farkı" });
    issueOpen = issue.body.number;
    expect((await admin.post(`${P()}/issues/${issue.body.id}/links`, { kind: "markup", targetId: markup1 })).status).toBe(200);
    // Ayşe's draft with her own issue: counted for her only.
    const draft = await ayse.post(`${P()}/versions/${versionA}/markups`, { page: 1, shapes: [rect] });
    expect(draft.body.published).toBe(false);
    const ayseIssue = await ayse.post(`${P()}/issues`, { title: "Taslak üstünde" });
    expect((await ayse.post(`${P()}/issues/${ayseIssue.body.id}/links`, { kind: "markup", targetId: draft.body.id })).status).toBe(200);
    // A markup made inside a review and not released: never counted, never reported.
    const adminId = (await handle.db.select().from(users).where(eq(users.email, "admin@7d.test")))[0]!.id;
    const [review] = await handle.db.insert(reviews).values({ projectId: pid, number: 1, name: "İnceleme", createdBy: adminId }).returning();
    await handle.db.insert(fileMarkups).values({ versionId: versionA, page: 1, shapes: [rect] as never, authorId: muratId, published: true, reviewId: review!.id });

    // A file in a folder Murat and Ayşe cannot see, with a markup and an issue on its version.
    const secret = await admin.upload(`${P()}/folders/${secretId}/files`, "GIZLI.pdf", "%PDF-1.4 x");
    expect(secret.status).toBe(200);
    const secretVersion = (await admin.get(`${P()}/folders/${secretId}/contents`)).body.files[0].latest.id;
    expect((await admin.post(`${P()}/versions/${secretVersion}/markups`, { page: 1, shapes: [rect], published: true })).status).toBe(200);
    const secretIssue = await admin.post(`${P()}/issues`, { title: "Gizli sorun" });
    issueOnSecret = secretIssue.body.number;
    expect((await admin.post(`${P()}/issues/${secretIssue.body.id}/links`, { kind: "version", targetId: secretVersion })).status).toBe(200);
  });

  it("shows 2 markups and 1 / 1 issues for the file in the Documents list", async () => {
    const counts = await murat.get(`${P()}/folders/${designId}/markup-counts`);
    expect(counts.status).toBe(200);
    // Only files with something to count; Ayşe's draft and the review markup are not Murat's to see.
    expect(counts.body).toEqual([{ fileId: fileA, versionId: versionA, markupCount: 2, draftMarkupCount: 0, issueCount: 1, openIssueCount: 1 }]);
    // Ayşe also sees her own draft and the issue linked to it.
    expect((await ayse.get(`${P()}/folders/${designId}/markup-counts`)).body).toEqual([
      { fileId: fileA, versionId: versionA, markupCount: 3, draftMarkupCount: 1, issueCount: 2, openIssueCount: 2 },
    ]);
    // Closing the issue keeps it in the total.
    const issues = await admin.get(`${P()}/issues`);
    const id = (issues.body.items ?? issues.body).find((i: { number: number }) => i.number === issueOpen).id;
    expect((await admin.patch(`${P()}/issues/${id}`, { status: "closed" })).status).toBe(200);
    expect((await murat.get(`${P()}/folders/${designId}/markup-counts`)).body[0]).toMatchObject({ issueCount: 1, openIssueCount: 0 });
    expect((await admin.patch(`${P()}/issues/${id}`, { status: "open" })).status).toBe(200);
  });

  it("keeps other users' drafts and unreleased review markups out of the counts and the report", async () => {
    const r = await query(murat, [
      { id: "markups", dataset: "markups", sort: [{ field: "page" }] },
      { id: "files", dataset: "files", fields: ["name", "markupCount", "issueCount", "openIssueCount"], sort: [{ field: "name" }] },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const rows = r.body.results.markups as ReportRow[];
    expect(rows).toHaveLength(2);
    expect(rows.map((m) => [m.file, m.page, m.status, m.author, m.authorCompany, m.issueCount, m.openIssueCount])).toEqual([
      ["A-101.pdf", 1, "published", "Murat", "Poyraz", 1, 1],
      ["A-101.pdf", 2, "published", "Murat", "Poyraz", 0, 0],
    ]);
    expect(rows[0]).toMatchObject({ fileId: fileA, version: 1, isLatest: true, fromReview: false, shapeCount: 1, folderState: "wip" });
    expect(String(rows[0]!.folderPath)).toMatch(/ \/ Tasarım$/);
    expect(r.body.results.files).toEqual([
      { name: "A-101.pdf", markupCount: 2, issueCount: 1, openIssueCount: 1 },
      { name: "A-102.pdf", markupCount: 0, issueCount: 0, openIssueCount: 0 },
    ]);
    // The draft's author sees it, as a draft.
    const own = await query(ayse, [{ id: "m", dataset: "markups", groupBy: ["status"], sort: [{ field: "status" }] }]);
    expect(own.body.results.m).toEqual([
      { status: "draft", count: 1 },
      { status: "published", count: 2 },
    ]);
  });

  it("leaves files in folders the caller cannot see out of the report", async () => {
    const q = [
      { id: "m", dataset: "markups", fields: ["file"], sort: [{ field: "file" }] },
      { id: "i", dataset: "issues", fields: ["number", "file", "folderPath"], sort: [{ field: "number" }] },
    ];
    const mine = await query(murat, q);
    expect(mine.body.results.m.map((r: ReportRow) => r.file)).toEqual(["A-101.pdf", "A-101.pdf"]);
    const issueRows = mine.body.results.i as ReportRow[];
    expect(issueRows.find((r) => r.number === issueOpen)).toMatchObject({ file: "A-101.pdf" });
    expect(String(issueRows.find((r) => r.number === issueOpen)!.folderPath)).toMatch(/Tasarım$/);
    // The issue itself is the project's; its file in the hidden folder is not named.
    expect(issueRows.find((r) => r.number === issueOnSecret)).toMatchObject({ file: null, folderPath: null });
    // Murat cannot ask for the hidden folder's counts either.
    expect((await murat.get(`${P()}/folders/${secretId}/markup-counts`)).status).toBe(404);

    // The administrator sees both folders.
    const all = await query(admin, q);
    expect(all.body.results.m.map((r: ReportRow) => r.file)).toEqual(["A-101.pdf", "A-101.pdf", "GIZLI.pdf"]);
    expect(all.body.results.i.find((r: ReportRow) => r.number === issueOnSecret)).toMatchObject({ file: "GIZLI.pdf" });
  });

  it("refreshes live reports when a markup or an issue link changes", async () => {
    const stamp = async () => (await murat.get(`${P()}/reports/stamp?datasets=markups`)).body.stamp as string;
    const before = await stamp();
    expect((await murat.post(`${P()}/versions/${versionA}/markups`, { page: 3, shapes: [rect], published: true })).status).toBe(200);
    const afterMarkup = await stamp();
    expect(afterMarkup).not.toBe(before);
    const issue = await admin.post(`${P()}/issues`, { title: "Yeni" });
    const between = await stamp();
    expect((await admin.post(`${P()}/issues/${issue.body.id}/links`, { kind: "version", targetId: versionA })).status).toBe(200);
    expect(await stamp()).not.toBe(between);
    expect((await murat.get(`${P()}/folders/${designId}/markup-counts`)).body[0]).toMatchObject({ markupCount: 3, issueCount: 2, openIssueCount: 2 });
  });
});
