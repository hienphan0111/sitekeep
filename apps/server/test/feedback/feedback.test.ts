// In-app feedback (docs/features/FEEDBACK.md): problem reports and suggestions with images are collected;
// Yönetim → Geri Bildirimler reads them (filters, status, internal note, GitHub link, export, delete).
// Administrators are told in the app; nobody is e-mailed (a fake transport proves it). Rate limit, audit
// rows, personal data export and anonymisation.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { and, eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, companies, disposalLog, feedback, feedbackAttachments, notifications, users } from "../../src/db/schema.js";
import { runRetention } from "../../src/privacy/retention.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { settleNotificationMail } from "../../src/workflow/notification-mail.js";
import { collectPersonalData } from "../../src/privacy/subject/export.js";
import { FEEDBACK_PER_HOUR } from "../../src/feedback/routes.js";
import { sniffImage } from "../../src/feedback/service.js";

const PW = "Sifre-1234567";
// 1x1 PNG
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = `data:image/png;base64,${PNG_B64}`;
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]).toString("base64")}`;
const GIF = `data:image/gif;base64,${Buffer.from("GIF89a\x01\x00\x01\x00").toString("base64")}`;

const sent: SendMailOptions[] = [];
const json = nodemailer.createTransport({ jsonTransport: true });
const capture = {
  sendMail: async (m: SendMailOptions) => {
    sent.push(m);
    return json.sendMail(m);
  },
} as unknown as Transporter;

let handle: DbHandle;
let app: FastifyInstance;
let dir: string;
let ids: Record<"admin" | "member" | "other" | "flood", string>;
let storage: LocalStorage;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-feedback-"));
  handle = await openDb("memory://");
  storage = new LocalStorage(path.join(dir, "storage"));
  app = await buildApp({
    db: handle.db,
    storage,
    jobs: new JobQueue(handle.db, storage),
    oauth: { publicUrl: "https://cde.example.test" },
    mailer: { transport: capture, from: "sitekeep@example.test", host: "mail.example.test:587" },
  });
  const hash = await hashPassword(PW);
  const [company] = await handle.db.insert(companies).values({ name: "Yüklenici A.Ş.", code: "YUK" }).returning();
  const rows = await handle.db
    .insert(users)
    .values([
      { email: "admin@fb.test", name: "Admin", passwordHash: hash, isAdmin: true },
      { email: "member@fb.test", name: "Member", passwordHash: hash, companyId: company!.id },
      { email: "other@fb.test", name: "Other", passwordHash: hash },
      { email: "flood@fb.test", name: "Flood", passwordHash: hash },
      { email: "member2@fb.test", name: "Member Two", passwordHash: hash },
    ])
    .returning();
  ids = { admin: rows[0]!.id, member: rows[1]!.id, other: rows[2]!.id, flood: rows[3]!.id };
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dir, { recursive: true, force: true });
});

async function login(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function client(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    let body: any = null;
    try {
      body = res.json();
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, headers: res.headers, raw: res.rawPayload };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    put: (u: string, p: unknown) => call("PUT", u, p),
    del: (u: string) => call("DELETE", u),
  };
}
type Client = ReturnType<typeof client>;

const base = { kind: "problem", category: "bug", page: "projects/:id/issues", context: { path: "/projects/x/issues", browser: "Chrome 142", os: "macOS", language: "tr", screen: "1440×900" } };

async function auditActions(targetId: string): Promise<string[]> {
  return (await handle.db.select().from(auditLog).where(and(eq(auditLog.targetType, "feedback"), eq(auditLog.targetId, targetId)))).map((r) => r.action);
}

describe("in-app feedback", () => {
  let admin: Client, member: Client, other: Client;
  let pid: string;
  let first: { id: string; ref: string };

  beforeAll(async () => {
    admin = client(await login("admin@fb.test"));
    member = client(await login("member@fb.test"));
    other = client(await login("other@fb.test"));
    const p = await admin.post("/projects", { code: "FB1", name: "Geri Bildirim Projesi", template: "empty" });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    pid = p.body.id;
    expect((await admin.post(`/projects/${pid}/members`, { email: "member@fb.test" })).status).toBe(200);
  });

  it("stores a problem report without a project, with its image, tells the administrators in the app only and audits it", async () => {
    const res = await member.post("/feedback", {
      ...base,
      title: "Filtre kayboluyor",
      message: "Sayfayı yenileyince filtre gidiyor.",
      attachments: [{ name: "ekran.png", dataUrl: PNG, screenshot: true }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(Object.keys(res.body)).toEqual(["id"]);
    const [stored] = await handle.db.select().from(feedback).where(eq(feedback.id, res.body.id));
    first = { id: res.body.id, ref: `GB-${String(stored!.number).padStart(4, "0")}` };
    const [row] = await handle.db.select().from(feedback).where(eq(feedback.id, first.id));
    expect(row).toMatchObject({ userId: ids.member, kind: "problem", category: "bug", projectId: null, status: "new" });
    expect(row!.context).toMatchObject({ browser: "Chrome 142", path: "/projects/x/issues" });
    const files = await handle.db.select().from(feedbackAttachments).where(eq(feedbackAttachments.feedbackId, first.id));
    expect(files.map((f) => [f.name, f.mime, f.screenshot])).toEqual([["ekran.png", "image/png", true]]);
    const notes = await handle.db.select().from(notifications).where(eq(notifications.kind, "feedback"));
    expect(notes.map((n) => n.userId)).toEqual([ids.admin]);
    expect(notes[0]!.link).toBe(`/administration?tab=feedback&id=${first.id}`);
    expect(notes[0]!.title).toContain(first.ref);
    expect(await auditActions(first.id)).toEqual(["feedback.created"]);
    await settleNotificationMail();
    expect(sent).toEqual([]);
  });

  it("links the project only when the person can open it", async () => {
    const ok = await member.post("/feedback", { ...base, kind: "idea", category: "ux", message: "Menü daha kısa olabilir.", projectId: pid });
    expect(ok.status).toBe(200);
    const [row] = await handle.db.select().from(feedback).where(eq(feedback.id, ok.body.id));
    expect(row!.projectId).toBe(pid);
    expect((await other.post("/feedback", { ...base, message: "x", projectId: pid })).status).toBe(404);
    // An id or a search in the page pattern is refused; the path keeps no query.
    expect((await member.post("/feedback", { ...base, message: "x", page: "projects/8c1f/issues?q=ali" })).status).toBe(400);
    expect((await member.post("/feedback", { ...base, message: "x", context: { path: "/projects?q=gizli" } })).status).toBe(400);
    expect((await member.post("/feedback", { ...base, message: "   " })).status).toBe(400);
  });

  it("accepts one real PNG, JPEG or WebP image within the size limit", async () => {
    // A JPEG with a path in its name keeps only the file name.
    const jpeg = await member.post("/feedback", { ...base, message: "jpeg", attachments: [{ name: "../../etc/foto.jpg", dataUrl: JPEG }] });
    expect(jpeg.status).toBe(200);
    const [j] = await handle.db.select().from(feedbackAttachments).where(eq(feedbackAttachments.feedbackId, jpeg.body.id));
    expect([j!.name, j!.mime]).toEqual(["foto.jpg", "image/jpeg"]);
    await admin.del(`/admin/feedback/${jpeg.body.id}`);
    // One image per feedback: a picture and a screenshot together are refused.
    const two = await member.post("/feedback", { ...base, message: "x", attachments: [{ name: "a.png", dataUrl: PNG }, { name: "s.png", dataUrl: PNG, screenshot: true }] });
    expect(two.status).toBe(400);
    expect(two.body.message).toMatch(/1 (image|görsel)/);
    expect(sniffImage(Buffer.from(PNG_B64, "base64"))).toBe("image/png");
    expect((await member.post("/feedback", { ...base, message: "gif", attachments: [{ name: "a.gif", dataUrl: GIF }] })).status).toBe(400);
    // A PNG declared as a JPEG (a renamed file) is refused.
    const mismatch = await member.post("/feedback", { ...base, message: "x", attachments: [{ name: "a.jpg", dataUrl: `data:image/jpeg;base64,${PNG_B64}` }] });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.message).toMatch(/PNG, JPEG|PNG, JPEG ya da WebP/);
    const big = Buffer.alloc(5 * 1024 * 1024 + 10);
    Buffer.from(PNG_B64, "base64").copy(big);
    const tooBig = await member.post("/feedback", { ...base, message: "x", attachments: [{ name: "big.png", dataUrl: `data:image/png;base64,${big.toString("base64")}` }] });
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.message).toMatch(/5 MB/);
  });

  it("only system administrators read feedback and its images; the sender has no way back to it", async () => {
    for (const url of ["/feedback/mine", `/feedback/${first.id}`]) expect((await member.get(url)).status).toBe(404);
    expect((await member.post(`/feedback/${first.id}/messages`, { body: "x" })).status).toBe(404);
    expect((await member.get("/admin/feedback")).status).toBe(403);
    expect((await member.get(`/admin/feedback/${first.id}`)).status).toBe(403);
    expect((await member.patch(`/admin/feedback/${first.id}`, { status: "done" })).status).toBe(403);
    expect((await member.del(`/admin/feedback/${first.id}`)).status).toBe(403);

    const detail = (await admin.get(`/admin/feedback/${first.id}`)).body;
    expect(detail).toMatchObject({ ref: first.ref, kind: "problem", internalNote: null, context: { browser: "Chrome 142" } });
    expect(detail.attachmentList).toHaveLength(1);
    const url = detail.attachmentList[0].url.replace("/api/v1", "");
    const img = await admin.get(url);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["x-content-type-options"]).toBe("nosniff");
    expect((await member.get(url)).status).toBe(403);
    expect((await other.get(url)).status).toBe(403);

    const list = (await admin.get("/admin/feedback")).body;
    expect(list.items.length).toBeGreaterThanOrEqual(2);
    const item = list.items.find((i: { id: string }) => i.id === first.id);
    expect(item).toMatchObject({ ref: first.ref, userName: "Member", companyName: "Yüklenici A.Ş.", attachments: 1, status: "new", hasNote: false });
    expect(list.projects).toEqual([{ id: pid, code: "FB1", name: "Geri Bildirim Projesi" }]);
    expect(list.counts.new).toBeGreaterThanOrEqual(2);
    // Filters: kind, project, company, status, reference and text search, dates.
    expect((await admin.get("/admin/feedback?kind=idea")).body.items.every((i: { kind: string }) => i.kind === "idea")).toBe(true);
    expect((await admin.get(`/admin/feedback?projectId=${pid}`)).body.items).toHaveLength(1);
    expect((await admin.get(`/admin/feedback?companyId=${list.companies[0].id}`)).body.items.length).toBeGreaterThanOrEqual(2);
    expect((await admin.get(`/admin/feedback?q=${first.ref}`)).body.items.map((i: { id: string }) => i.id)).toEqual([first.id]);
    expect((await admin.get(`/admin/feedback?q=${encodeURIComponent("filtre gidiyor")}`)).body.items.map((i: { id: string }) => i.id)).toEqual([first.id]);
    expect((await admin.get("/admin/feedback?status=done")).body.items).toEqual([]);
    expect((await admin.get("/admin/feedback?from=2000-01-01&to=2000-01-02")).body.items).toEqual([]);
  });

  it("changes status, category, internal note and GitHub link without telling the sender; audits without the note's text", async () => {
    const before = (await handle.db.select().from(notifications).where(eq(notifications.userId, ids.member))).length;
    expect((await admin.patch(`/admin/feedback/${first.id}`, { githubUrl: "https://example.com/x" })).status).toBe(400);
    const res = await admin.patch(`/admin/feedback/${first.id}`, {
      status: "planned",
      category: "ux",
      internalNote: "  Yeniden ürettim; filtre durumu saklanmıyor.  ",
      githubUrl: "https://github.com/sitekeephq/sitekeep-internal/issues/1",
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "planned", category: "ux", hasNote: true, internalNote: "Yeniden ürettim; filtre durumu saklanmıyor.", githubUrl: "https://github.com/sitekeephq/sitekeep-internal/issues/1" });
    expect((await handle.db.select().from(notifications).where(eq(notifications.userId, ids.member))).length).toBe(before);
    await settleNotificationMail();
    expect(sent).toEqual([]);
    expect(await auditActions(first.id)).toEqual(["feedback.created", "feedback.updated"]);
    const [updated] = await handle.db.select().from(auditLog).where(and(eq(auditLog.action, "feedback.updated"), eq(auditLog.targetId, first.id)));
    expect(updated!.details).toMatchObject({ changes: { status: { from: "new", to: "planned" }, category: { from: "bug", to: "ux" }, internalNote: true } });
    expect(JSON.stringify(updated!.details)).not.toContain("saklanmıyor");
    // An empty note clears it.
    expect((await admin.patch(`/admin/feedback/${first.id}`, { internalNote: "  " })).body.internalNote).toBeNull();
    await admin.patch(`/admin/feedback/${first.id}`, { internalNote: "Yeniden ürettim; filtre durumu saklanmıyor." });
  });

  it("exports the filtered list as CSV and Excel", async () => {
    const csv = await admin.get("/admin/feedback/export?format=csv&kind=problem");
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    const text = csv.raw.toString("utf8");
    expect(text).toContain(first.ref);
    expect(text).toContain("Filtre kayboluyor");
    expect(text).not.toContain("Menü daha kısa");
    const xlsx = await admin.get("/admin/feedback/export?format=xlsx");
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers["content-type"]).toContain("spreadsheetml");
    expect(xlsx.raw.subarray(0, 2).toString()).toBe("PK");
    expect((await member.get("/admin/feedback/export?format=csv")).status).toBe(403);
    expect((await admin.get("/admin/feedback/export?format=pdf")).status).toBe(400);
  });

  it("limits new items per person and hour", async () => {
    const flood = client(await login("flood@fb.test"));
    for (let i = 0; i < FEEDBACK_PER_HOUR; i++) expect((await flood.post("/feedback", { ...base, message: `#${i}` })).status).toBe(200);
    const limited = await flood.post("/feedback", { ...base, message: "one more" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("is in the personal data export with the internal note; anonymisation removes the image", async () => {
    const data = await collectPersonalData(handle.db, ids.member);
    expect(data.feedback!.find((f) => f.ref === first.ref)).toMatchObject({ internalNote: "Yeniden ürettim; filtre durumu saklanmıyor.", status: "planned" });
    expect(data.feedback_attachments).toHaveLength(1);
    // The GitHub link points into the team's own tracker: not part of the export.
    expect(JSON.stringify(data.feedback)).not.toContain("github.com");

    const res = await admin.post(`/admin/users/${ids.member}/anonymise`, { confirmEmail: "member@fb.test" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.removed.feedbackImages).toBe(1);
    expect(await handle.db.select().from(feedbackAttachments).where(eq(feedbackAttachments.feedbackId, first.id))).toEqual([]);
    const [row] = await handle.db.select().from(feedback).where(eq(feedback.id, first.id));
    expect(row!.message).toBe("Sayfayı yenileyince filtre gidiyor.");
    expect(row!.context).not.toHaveProperty("browser");
  });

  it("deletes an item with its stored images", async () => {
    const created = await other.post("/feedback", { ...base, message: "silinecek", attachments: [{ name: "a.png", dataUrl: PNG }] });
    const folder = path.join(dir, "storage", "feedback", created.body.id);
    expect(readdirSync(folder)).toHaveLength(1);
    expect((await admin.del(`/admin/feedback/${created.body.id}`)).status).toBe(200);
    expect(await handle.db.select().from(feedback).where(eq(feedback.id, created.body.id))).toEqual([]);
    expect(readdirSync(folder)).toHaveLength(0);
    expect(await auditActions(created.body.id)).toEqual(["feedback.created", "feedback.deleted"]);
  });

  it("deletes closed feedback with its image after the retention period (24 months by default, configurable)", async () => {
    const now = new Date("2030-06-15T12:00:00Z");
    const months = (n: number) => new Date(Date.UTC(2030, 5 - n, 15, 11));
    const make = async (status: "done" | "closed" | "planned", changed: Date) => {
      const r = await other.post("/feedback", { ...base, message: `saklama ${status}`, attachments: [{ name: "a.png", dataUrl: PNG }] });
      expect(r.status).toBe(200);
      await handle.db.update(feedback).set({ status, updatedAt: changed }).where(eq(feedback.id, r.body.id));
      return r.body.id as string;
    };
    expect((await admin.get("/admin/privacy")).body.settings.feedbackRetentionMonths).toBe(24);
    const oldDone = await make("done", months(25));
    const oldClosed = await make("closed", months(30));
    const recentDone = await make("done", months(23));
    const oldOpen = await make("planned", months(40));
    const oldDoneFolder = path.join(dir, "storage", "feedback", oldDone);
    expect(readdirSync(oldDoneFolder)).toHaveLength(1);

    const r = await runRetention(handle.db, storage, now);
    expect(r.failed).toEqual([]);
    const entry = r.entries.find((e) => e.category === "feedback");
    expect(entry).toMatchObject({ count: 2, basis: "feedbackRetentionMonths=24", method: "delete+storage", details: { images: 2 } });
    const left = new Set((await handle.db.select({ id: feedback.id }).from(feedback)).map((f) => f.id));
    expect([oldDone, oldClosed].some((id) => left.has(id))).toBe(false);
    expect(left.has(recentDone) && left.has(oldOpen)).toBe(true);
    expect(readdirSync(oldDoneFolder)).toHaveLength(0);
    expect((await handle.db.select().from(disposalLog).where(eq(disposalLog.category, "feedback"))).map((d) => d.count)).toEqual([2]);

    // Privacy Centre → Retention: other periods or never; only the offered choices. (The run in 2030
    // ended today's sessions: sign in again.)
    admin = client(await login("admin@fb.test"));
    member = client(await login("member2@fb.test"));
    expect((await admin.put("/admin/privacy/settings", { feedbackRetentionMonths: 13 })).status).toBe(400);
    expect((await member.put("/admin/privacy/settings", { feedbackRetentionMonths: 12 })).status).toBe(403);
    expect((await admin.put("/admin/privacy/settings", { feedbackRetentionMonths: null })).body.settings.feedbackRetentionMonths).toBeNull();
    expect((await runRetention(handle.db, storage, new Date("2040-01-01T00:00:00Z"))).entries.find((e) => e.category === "feedback")).toBeUndefined();
    admin = client(await login("admin@fb.test"));
    expect((await admin.put("/admin/privacy/settings", { feedbackRetentionMonths: 6 })).body.settings.feedbackRetentionMonths).toBe(6);
    const r2 = await runRetention(handle.db, storage, now);
    expect(r2.entries.find((e) => e.category === "feedback")).toMatchObject({ count: 1, basis: "feedbackRetentionMonths=6" });
    await admin.put("/admin/privacy/settings", { feedbackRetentionMonths: 24 });
  });
});
