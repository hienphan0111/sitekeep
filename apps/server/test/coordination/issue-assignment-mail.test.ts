// Issue assignment e-mail (docs/features/WORKFLOW_EMAIL.md, kind issue.assigned): the assignee is mailed
// once when an issue is created for them or reassigned to them, in their language, with project, who
// assigned it, due date and link; never the person who assigned it; the "assigned" preference and the
// Privacy Centre switch apply; a bulk reassignment gives one mail per person. A fake transport: no real mail.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { mailTypeOf, settleNotificationMail } from "../../src/workflow/notification-mail.js";
import { capability, provideCapability, type Capabilities } from "../../src/sdk/capabilities.js";

const PW = "Sifre-1234567";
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

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-issuemail-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dir, "storage"));
  app = await buildApp({
    db: handle.db,
    storage,
    jobs: new JobQueue(handle.db, storage),
    oauth: { publicUrl: "https://cde.example.test" },
    mailer: { transport: capture, from: "sitekeep@example.test", host: "mail.example.test:587" },
  });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dir, { recursive: true, force: true });
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function api(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    return { status: res.statusCode, body: res.body ? (res.json() as any) : null };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
  };
}
type Client = ReturnType<typeof api>;

async function mailsTo(email: string, from: number): Promise<SendMailOptions[]> {
  await settleNotificationMail();
  return sent.slice(from).filter((m) => m.to === email);
}

describe("issue assignment e-mail", () => {
  let admin: Client, murat: Client, semih: Client;
  const ids: Record<string, string> = {};
  let pid = "";
  const P = () => `/projects/${pid}`;

  it("is an 'assigned' notification kind", () => {
    expect(mailTypeOf("issue.assigned")).toBe("assigned");
  });

  it("sets up a project with two members (Semih reads Turkish)", async () => {
    admin = api(await login("admin@7d.test"));
    const p = await admin.post("/projects", { code: "TRB", name: "Trabzon Tramvay" });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    pid = p.body.id;
    for (const [key, name] of [["murat", "Murat Kaya"], ["semih", "Semih"]] as const) {
      ids[key] = (await admin.post("/users", { email: `${key}@is.test`, name, password: PW })).body.id;
      expect((await admin.post(`${P()}/members`, { email: `${key}@is.test` })).status).toBe(200);
    }
    murat = api(await login("murat@is.test"));
    semih = api(await login("semih@is.test"));
    expect((await semih.patch("/me/prefs", { language: "tr" })).status).toBe(200);
    expect((await murat.patch("/me/prefs", { language: "en" })).status).toBe(200);
  });

  it("mails the assignee of a new issue once, in their language, with project, assigner, due date and link", async () => {
    const from = sent.length;
    const r = await murat.post(`${P()}/issues`, { title: "Ray kaynağı çatlak", assigneeUserId: ids.semih, dueDate: "2026-12-12" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const mails = await mailsTo("semih@is.test", from);
    expect(mails).toHaveLength(1);
    expect(sent.slice(from)).toHaveLength(1); // not the person who assigned it
    const m = mails[0]!;
    expect(String(m.subject)).toBe(`[TRB] #${r.body.number} numaralı sorun size atandı: Ray kaynağı çatlak`);
    const text = String(m.text);
    expect(text).toContain("Proje: TRB · Trabzon Tramvay");
    expect(text).toContain("Atayan: Murat Kaya");
    expect(text).toContain("Termin: 12 Aralık 2026");
    expect(text).toContain(`https://cde.example.test/projects/${pid}/issues/${r.body.id}`);
    expect((await semih.get("/notifications")).body.map((n: { kind: string }) => n.kind)).toContain("issue.assigned");
  });

  it("mails on reassignment only (not on other edits, not to the person assigning themselves)", async () => {
    const r = await admin.post(`${P()}/issues`, { title: "Katener direği" });
    const iid = r.body.id;
    let from = sent.length;
    expect((await admin.patch(`${P()}/issues/${iid}`, { assigneeUserId: ids.murat })).status).toBe(200);
    const mails = await mailsTo("murat@is.test", from);
    expect(mails).toHaveLength(1);
    expect(String(mails[0]!.text)).toContain("Assigned by: Admin"); // Murat reads English
    expect(String(mails[0]!.subject)).toContain("Issue #");

    from = sent.length;
    // Same assignee again, another field: no mail.
    expect((await admin.patch(`${P()}/issues/${iid}`, { assigneeUserId: ids.murat, priority: "high" })).status).toBe(200);
    expect((await admin.patch(`${P()}/issues/${iid}`, { dueDate: "2027-01-05" })).status).toBe(200);
    // The assignee hands it to themselves? Already theirs; Murat takes another one himself: no mail.
    const own = await murat.post(`${P()}/issues`, { title: "Kendi işim", assigneeUserId: ids.murat });
    expect(own.status).toBe(200);
    await settleNotificationMail();
    expect(sent).toHaveLength(from);
  });

  it("respects the person's 'assigned' e-mail choice (the in-app notification stays)", async () => {
    expect((await semih.patch("/me/prefs", { emailNotifications: { assigned: false } })).status).toBe(200);
    const from = sent.length;
    const r = await murat.post(`${P()}/issues`, { title: "Sessiz atama", assigneeUserId: ids.semih });
    expect(r.status).toBe(200);
    expect(await mailsTo("semih@is.test", from)).toHaveLength(0);
    const titles = (await semih.get("/notifications")).body.map((n: { title: string }) => n.title);
    expect(titles.some((t: string) => t.includes("Sessiz atama"))).toBe(true);
    expect((await semih.patch("/me/prefs", { emailNotifications: { assigned: true } })).status).toBe(200);
  });

  it("sends nothing while SMTP is switched off in the Privacy Centre", async () => {
    expect((await admin.put("/admin/privacy/connections/smtp", { enabled: false })).status).toBe(200);
    const from = sent.length;
    expect((await murat.post(`${P()}/issues`, { title: "Kapalı SMTP", assigneeUserId: ids.semih })).status).toBe(200);
    await settleNotificationMail();
    expect(sent).toHaveLength(from);
    expect((await admin.put("/admin/privacy/connections/smtp", { enabled: true })).status).toBe(200);
  });

  it("gives one mail per person for a bulk reassignment, listing the issues", async () => {
    const made: { id: string; number: number }[] = [];
    for (const title of ["Toplu A", "Toplu B", "Toplu C"]) made.push((await admin.post(`${P()}/issues`, { title })).body);
    const from = sent.length;
    const r = await admin.post(`${P()}/issues/bulk`, { ids: made.map((i) => i.id), patch: { assigneeUserId: ids.semih } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.updated).toHaveLength(3);
    const mails = await mailsTo("semih@is.test", from);
    expect(mails).toHaveLength(1);
    expect(String(mails[0]!.subject)).toBe("[TRB] Size 3 sorun atandı");
    const text = String(mails[0]!.text);
    for (const i of made) expect(text).toContain(`#${i.number} Toplu`);
    expect(text).toContain(`https://cde.example.test/projects/${pid}/issues?sorumlu=${ids.semih}`);

    // The same bulk edit again: nobody newly assigned, no mail.
    const again = sent.length;
    expect((await admin.post(`${P()}/issues/bulk`, { ids: made.map((i) => i.id), patch: { assigneeUserId: ids.semih } })).status).toBe(200);
    await settleNotificationMail();
    expect(sent).toHaveLength(again);
  });

  it("sends no e-mail for an issue linked to Autodesk ACC (Connect's connect.externalLinks), single or bulk; in-app stays", async () => {
    const linkedIssue = (await admin.post(`${P()}/issues`, { title: "ACC sorunu" })).body;
    const local = (await admin.post(`${P()}/issues`, { title: "Yerel sorun" })).body;
    const linked = new Set<string>([linkedIssue.id]);
    const before = capability("connect.externalLinks");
    const asked: string[][] = [];
    const fake: Capabilities["connect.externalLinks"] = {
      linkedIds: async (_db, type, ids) => (asked.push(ids), new Set(type === "issue" ? ids.filter((i) => linked.has(i)) : [])),
    };
    provideCapability("connect.externalLinks", fake);
    try {
      let from = sent.length;
      expect((await admin.patch(`${P()}/issues/${linkedIssue.id}`, { assigneeUserId: ids.semih })).status).toBe(200);
      await settleNotificationMail();
      expect(sent).toHaveLength(from);
      const inApp = (await semih.get("/notifications")).body.filter((n: { kind: string; link: string }) => n.kind === "issue.assigned" && n.link.endsWith(linkedIssue.id));
      expect(inApp).toHaveLength(1);

      // Bulk: the linked one (to Murat) gets no mail, the local one does; one mail in all.
      from = sent.length;
      const r = await admin.post(`${P()}/issues/bulk`, { ids: [linkedIssue.id, local.id], patch: { assigneeUserId: ids.murat } });
      expect(r.body.updated).toHaveLength(2);
      const mails = await mailsTo("murat@is.test", from);
      expect(mails).toHaveLength(1);
      expect(String(mails[0]!.subject)).toContain("Yerel sorun");
      expect(sent.slice(from)).toHaveLength(1);
      expect(asked.some((x) => x.includes(local.id))).toBe(true);
    } finally {
      if (before) provideCapability("connect.externalLinks", before);
      else provideCapability("connect.externalLinks", { linkedIds: async () => new Set<string>() });
    }
  });
});
