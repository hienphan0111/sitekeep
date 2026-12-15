// Platform 0.7.0 (#207): scheduled report e-mails through the core — the reminder round queues runs
// on the job queue; each recipient gets a PDF of the data THEY may see; removed, deactivated and
// opted-out people are skipped and noted; failures are retried a bounded number of times; every
// attempt is audited without content. No real e-mail leaves the test (a capturing transport).
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../../src/db/index.js";
import { auditLog, jobs as jobsTable, users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";
import { runDueReminders } from "../../../src/workflow/reminders.js";
import { extractPdfText } from "../../../src/docintel/extract.js";
import { moduleAtLeast } from "../../helpers/modules.js";

const PW = "Sifre-1234567";
const sent: SendMailOptions[] = [];
/** Addresses whose mail the fake server refuses. */
const refuse = new Set<string>();
const json = nodemailer.createTransport({ jsonTransport: true });
const capture = {
  sendMail: async (m: SendMailOptions) => {
    if (refuse.has(String(m.to))) throw new Error("550 mailbox unavailable");
    // The JSON transport rewrites attachments in place: keep our own copy.
    sent.push({ ...m, attachments: (m.attachments ?? []).map((a) => ({ ...a })) });
    return json.sendMail(m);
  },
} as unknown as Transporter;
let handle: DbHandle;
let app: FastifyInstance;
let queue: JobQueue;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-psched-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dir, "storage"));
  queue = new JobQueue(handle.db, storage);
  app = await buildApp({
    db: handle.db,
    storage,
    jobs: queue,
    secretKey: Buffer.alloc(32, 7),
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
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body };
  };
  return { get: (u: string) => call("GET", u), post: (u: string, p?: unknown) => call("POST", u, p ?? {}), put: (u: string, p: unknown) => call("PUT", u, p), patch: (u: string, p: unknown) => call("PATCH", u, p), del: (u: string) => call("DELETE", u) };
}
async function pdfText(m: SendMailOptions): Promise<string> {
  const a = (m.attachments as { content: Buffer; contentType: string; filename: string }[] | undefined)?.[0];
  expect(a?.contentType).toBe("application/pdf");
  const out = await extractPdfText({ data: new Uint8Array(a!.content) }, { maxPages: 20 });
  return out.pages.map((p) => p.items.map((i) => i.s).join("\n")).join("\n");
}
const pdfBytes = (m: SendMailOptions) => Buffer.from((m.attachments as { content: Buffer }[])[0]!.content).toString("base64");
const to = (email: string) => sent.filter((m) => m.to === email);

describe.skipIf(!moduleAtLeast("platform", "0.7.0"))("Platform: scheduled report e-mails", () => {
  let admin: ReturnType<typeof api>;
  let ayse: ReturnType<typeof api>;
  let pid: string;
  let rid: string;
  let sid: string;
  let roleId: string;
  const ids: Record<string, string> = {};
  const base = () => `/projects/${pid}/reports/${rid}/schedules`;
  /** Runs the scheduler round at the schedule's next run, then the queued jobs. */
  async function runNext(): Promise<void> {
    const list = (await admin.get(base())).body.schedules as { id: string; nextRunAt: string }[];
    const at = new Date(list.find((s) => s.id === sid)!.nextRunAt);
    await runDueReminders(handle.db, new Date(at.getTime() + 60_000));
    await queue.drain();
  }
  const lastRun = async () => ((await admin.get(base())).body.schedules as any[]).find((s) => s.id === sid).lastRun;

  it("sets up a project, members, a role and a dashboard with an admin-only query", async () => {
    admin = api(await login("admin@7d.test"));
    pid = (await admin.post("/projects", { code: "RS", name: "Rapor Planı" })).body.id;
    for (const key of ["ayse", "bora", "cem"]) {
      ids[key] = (await admin.post("/users", { email: `${key}@rs.test`, name: key, password: PW })).body.id;
      expect((await admin.post(`/projects/${pid}/members`, { email: `${key}@rs.test` })).status).toBe(200);
    }
    ayse = api(await login("ayse@rs.test"));
    expect((await ayse.patch("/me/prefs", { language: "en" })).status).toBe(200);
    const role = await admin.post(`/projects/${pid}/roles`, { name: "Saha" });
    expect(role.status, JSON.stringify(role.body)).toBe(200);
    roleId = role.body.id;
    for (const u of [ids.bora, ids.cem]) expect((await admin.post(`/projects/${pid}/roles/${roleId}/members/${u}`)).status).toBeLessThan(300);
    const d = await admin.post(`/projects/${pid}/reports`, {
      name: "Haftalık Özet",
      html: "<h1>x</h1>",
      sharing: "project",
      queries: [
        { id: "people", spec: { dataset: "members" } },
        { id: "log", spec: { dataset: "activity" } },
      ],
    });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    rid = d.body.id;
  });

  it("only the owner or a project admin manages schedules; the rule, recipients and roles are checked", async () => {
    expect((await ayse.get(base())).status).toBe(403);
    ids.admin = (await handle.db.select({ id: users.id }).from(users).where(eq(users.email, "admin@7d.test")))[0]!.id;
    const good = { frequency: "weekly", weekday: 1, time: "07:00", timeZone: "Europe/Istanbul", recipientIds: [ids.admin, ids.ayse], roleIds: [roleId] };
    expect((await admin.post(base(), { ...good, timeZone: "Mars/Olympus" })).status).toBe(400);
    expect((await admin.post(base(), { ...good, time: "25:00" })).status).toBe(400);
    expect((await admin.post(base(), { ...good, recipientIds: [], roleIds: [] })).status).toBe(400);
    expect((await admin.post(base(), { ...good, roleIds: ["00000000-0000-4000-8000-000000000000"] })).status).toBe(400);
    const s = await admin.post(base(), { ...good, subject: "Saha özeti", message: "Pazartesi toplantısı için." });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const row = s.body.schedules[0];
    sid = row.id;
    expect(row).toMatchObject({ frequency: "weekly", weekday: 1, time: "07:00", timeZone: "Europe/Istanbul", roleNames: ["Saha"], enabled: true, lastRun: null });
    // Next Monday 07:00 in Istanbul = 04:00Z.
    const next = new Date(row.nextRunAt);
    expect(next.getUTCDay()).toBe(1);
    expect(next.getUTCHours()).toBe(4);
    expect(next.getTime()).toBeGreaterThan(Date.now());
    expect(s.body.viewerIds).toEqual(expect.arrayContaining([ids.ayse, ids.bora, ids.cem]));
  });

  it("each recipient gets a PDF of the data they may see, in their language, with a link and a stop link", async () => {
    sent.length = 0;
    await runNext();
    expect(sent.map((m) => m.to).sort()).toEqual(["admin@7d.test", "ayse@rs.test", "bora@rs.test", "cem@rs.test"]);
    const [a, y, b, c] = ["admin@7d.test", "ayse@rs.test", "bora@rs.test", "cem@rs.test"].map((e) => to(e)[0]!);
    // The admin sees the project's activity; the members see only that it is not theirs to see.
    const adminPdf = await pdfText(a!);
    const aysePdf = await pdfText(y!);
    expect(adminPdf).toContain("report.created");
    expect(aysePdf).not.toContain("report.created");
    expect(aysePdf).toContain("'activity'");
    expect(adminPdf).not.toContain("'activity'");
    // Bora and Cem have the same access and language: one rendering is shared; never with the admin.
    expect(pdfBytes(b!)).toBe(pdfBytes(c!));
    expect(pdfBytes(a!)).not.toBe(pdfBytes(b!));
    // Language: Ayşe chose English.
    expect(String(y!.text)).toContain("Hello ayse");
    expect(String(y!.subject)).toBe("[RS] Saha özeti");
    expect(String(y!.text)).toContain("Pazartesi toplantısı için.");
    expect(String(y!.text)).toContain(`https://cde.example.test/projects/${pid}/reports/${rid}`);
    expect(String(y!.text)).toContain(`?unsubscribe=${sid}`);
    const run = await lastRun();
    expect(run).toMatchObject({ trigger: "schedule", status: "sent", attempts: 1, sent: 4, skipped: [], failed: [] });
  });

  it("the round claims an occurrence once", async () => {
    sent.length = 0;
    const list = (await admin.get(base())).body.schedules as { nextRunAt: string }[];
    const at = new Date(new Date(list[0]!.nextRunAt).getTime() + 60_000);
    await runDueReminders(handle.db, at);
    await runDueReminders(handle.db, at);
    await queue.drain();
    expect(to("ayse@rs.test")).toHaveLength(1);
  });

  it("skips and notes people who stopped it, left the project, were deactivated or lost access", async () => {
    // Ayşe stops it from the e-mail's link (the dashboard page).
    const mine = await ayse.get(`${base()}/mine`);
    expect(mine.body).toEqual([expect.objectContaining({ id: sid, optedOut: false })]);
    expect((await ayse.post(`${base()}/${sid}/opt-out`)).status).toBe(200);
    expect((await ayse.get(`${base()}/mine`)).body[0].optedOut).toBe(true);
    expect((await admin.del(`/projects/${pid}/members/${ids.bora}`)).status).toBeLessThan(300);
    expect((await admin.patch(`/users/${ids.cem}`, { disabled: true })).status).toBe(200);
    sent.length = 0;
    await runNext();
    expect(sent.map((m) => m.to)).toEqual(["admin@7d.test"]);
    const run = await lastRun();
    expect(run.status).toBe("sent");
    expect(run.skipped).toEqual(
      expect.arrayContaining([
        { name: "ayse", reason: "opted_out" },
        { name: "cem", reason: "inactive" },
      ]),
    );
    // Bora left the project: no longer a role member either, so not even listed — or listed as not a member.
    expect(run.skipped.find((s: { name: string }) => s.name === "bora")?.reason ?? "not_member").toBe("not_member");
    expect((await admin.get(base())).body.schedules[0].optedOutNames).toEqual(["ayse"]);

    // Back in; then the dashboard is narrowed to administrators: Ayşe can no longer open it.
    expect((await ayse.del(`${base()}/${sid}/opt-out`)).status).toBe(200);
    expect((await admin.patch(`/projects/${pid}/reports/${rid}`, { sharing: "admins" })).status).toBe(200);
    sent.length = 0;
    await runNext();
    expect(sent.map((m) => m.to)).toEqual(["admin@7d.test"]);
    expect((await lastRun()).skipped).toEqual(expect.arrayContaining([{ name: "ayse", reason: "no_access" }]));
    expect((await admin.patch(`/projects/${pid}/reports/${rid}`, { sharing: "project" })).status).toBe(200);
  });

  it("retries the failed recipients a bounded number of times; the owner sees the status", async () => {
    refuse.add("ayse@rs.test");
    sent.length = 0;
    await runNext();
    let run = await lastRun();
    expect(run).toMatchObject({ status: "retrying", attempts: 1, error: "send", sent: 1, failed: [{ name: "ayse", reason: "send" }] });
    // The retry waits (runAfter); let it run now.
    const due = async () => {
      await handle.db.update(jobsTable).set({ runAfter: new Date(Date.now() - 1000) }).where(eq(jobsTable.status, "queued"));
      await queue.drain();
    };
    refuse.delete("ayse@rs.test");
    await due();
    run = await lastRun();
    expect(run).toMatchObject({ status: "sent", attempts: 2, sent: 2, failed: [] });
    // The admin got it once (the retry only tried Ayşe).
    expect(to("admin@7d.test")).toHaveLength(1);
    expect(to("ayse@rs.test")).toHaveLength(1);

    // Failing every time: three attempts, then it stops as partly sent.
    refuse.add("ayse@rs.test");
    sent.length = 0;
    await runNext();
    await due();
    await due();
    run = await lastRun();
    expect(run).toMatchObject({ status: "partial", attempts: 3, sent: 1, failed: [{ name: "ayse", reason: "send" }] });
    await due();
    expect((await lastRun()).attempts).toBe(3);
    expect(to("admin@7d.test")).toHaveLength(1);

    // Paused before its retry: the retry sends nothing; what attempt 1 did stands.
    sent.length = 0;
    await runNext();
    expect((await lastRun()).status).toBe("retrying");
    expect((await admin.patch(`${base()}/${sid}`, { enabled: false })).status).toBe(200);
    refuse.delete("ayse@rs.test");
    await due();
    expect(await lastRun()).toMatchObject({ status: "partial", error: "paused", attempts: 2, sent: 1 });
    expect(to("ayse@rs.test")).toHaveLength(0);
    expect((await admin.patch(`${base()}/${sid}`, { enabled: true })).status).toBe(200);
  });

  it("every attempt is audited with who and what, never the content", async () => {
    const rows = await handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "report.schedule_sent"), eq(auditLog.targetId, rid)));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    const details = rows.map((r) => JSON.stringify(r.details));
    expect(details.join("\n")).not.toContain("Pazartesi");
    expect(details.join("\n")).not.toContain("report.created");
    expect(details.join("\n")).not.toContain("@rs.test");
    expect(rows[0]!.userId).toBe(ids.admin);
    expect(rows.some((r) => (r.details as { failed?: unknown[] }).failed?.length)).toBe(true);
  });

  it("'send test to me' goes to the caller only, once at a time; pause and delete", async () => {
    sent.length = 0;
    const t1 = await admin.post(`${base()}/${sid}/test`);
    expect(t1.status, JSON.stringify(t1.body)).toBe(200);
    expect((await admin.post(`${base()}/${sid}/test`)).status).toBe(409);
    await queue.drain();
    expect(sent.map((m) => m.to)).toEqual(["admin@7d.test"]);
    expect(String(sent[0]!.text)).not.toContain("unsubscribe");
    expect((await lastRun()).trigger).toBe("test");

    const paused = await admin.patch(`${base()}/${sid}`, { enabled: false });
    expect(paused.body.schedules[0]).toMatchObject({ enabled: false, nextRunAt: null });
    sent.length = 0;
    await runDueReminders(handle.db, new Date(Date.now() + 30 * 86_400_000));
    await queue.drain();
    expect(sent).toHaveLength(0);

    // Monthly on the 31st, resumed: next run on a month's last day at most.
    const monthly = await admin.patch(`${base()}/${sid}`, { enabled: true, frequency: "monthly", monthDay: 31, time: "18:30", timeZone: "UTC" });
    const next = new Date(monthly.body.schedules[0].nextRunAt);
    expect(next.getUTCHours()).toBe(18);
    expect(next.getUTCMinutes()).toBe(30);
    expect(new Date(next.getTime() + 86_400_000).getUTCDate()).toBe(1);

    expect((await admin.del(`${base()}/${sid}`)).body.schedules).toEqual([]);
  });
});
