// Issues linked to Autodesk ACC (Connect 0.10.1, capability connect.externalLinks): reassigning one gives the
// in-app notification only, no e-mail (ACC mails its own people); an issue without a link is mailed as usual.
// A fake mail transport: no real e-mail.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { encryptSecret } from "../../../src/core/platform/secrets.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";
import { openDb, type DbHandle } from "../../../src/db/index.js";
import { users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { settleNotificationMail } from "../../../src/workflow/notification-mail.js";
import { autodeskConnections, externalEntityLinks } from "@sitekeephq/sitekeep-ee-connect/internal/schema-tables.js";
import { moduleAtLeast } from "../../helpers/modules.js";

const PW = "Sifre-1234567";
const key = Buffer.alloc(32, 7);
const sent: SendMailOptions[] = [];
const json = nodemailer.createTransport({ jsonTransport: true });
const capture = { sendMail: async (m: SendMailOptions) => (sent.push(m), json.sendMail(m)) } as unknown as Transporter;
let handle: DbHandle;
let app: FastifyInstance;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-acc-mail-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dir, "storage"));
  app = await buildApp({
    db: handle.db,
    storage,
    jobs: new JobQueue(handle.db, storage),
    secretKey: key,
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
  return { get: (u: string) => call("GET", u), post: (u: string, p?: unknown) => call("POST", u, p ?? {}), patch: (u: string, p: unknown) => call("PATCH", u, p) };
}

describe.skipIf(!moduleAtLeast("connect", "0.10.1"))("assignment e-mail and ACC-linked issues", () => {
  it("does not mail the reassignment of an ACC-linked issue (single and bulk); in-app stays", async () => {
    const admin = api(await login("admin@7d.test"));
    const adminId = (await admin.get("/auth/me")).body.id as string;
    const pid = (await admin.post("/projects", { code: "ACM", name: "ACC mail" })).body.id as string;
    const semihId = (await admin.post("/users", { email: "semih@acm.test", name: "Semih", password: PW })).body.id as string;
    expect((await admin.post(`/projects/${pid}/members`, { email: "semih@acm.test" })).status).toBe(200);
    const semih = api(await login("semih@acm.test"));
    const accIssue = (await admin.post(`/projects/${pid}/issues`, { title: "ACC'den gelen" })).body;
    const local = (await admin.post(`/projects/${pid}/issues`, { title: "Yerel" })).body;
    const [c] = await handle.db
      .insert(autodeskConnections)
      .values({
        projectId: pid,
        clientId: "client",
        externalProjectId: "b.acc-1",
        accessTokenEnc: encryptSecret(key, "access"),
        refreshTokenEnc: encryptSecret(key, "refresh"),
        tokenExpiresAt: new Date(Date.now() + 3600_000),
        status: "ready",
        enabled: false,
        createdBy: adminId,
        authorizedBy: adminId,
      })
      .returning();
    await handle.db.insert(externalEntityLinks).values({ connectionId: c!.id, kind: "issue", externalId: "acc-issue-1", nativeType: "issue", nativeId: accIssue.id });

    sent.length = 0;
    expect((await admin.patch(`/projects/${pid}/issues/${accIssue.id}`, { assigneeUserId: semihId })).status).toBe(200);
    await settleNotificationMail();
    expect(sent).toHaveLength(0);
    const inApp = (await semih.get("/notifications")).body.filter((n: { kind: string }) => n.kind === "issue.assigned");
    expect(inApp).toHaveLength(1);

    // The unlinked issue is mailed.
    expect((await admin.patch(`/projects/${pid}/issues/${local.id}`, { assigneeUserId: semihId })).status).toBe(200);
    await settleNotificationMail();
    expect(sent.map((m) => m.to)).toEqual(["semih@acm.test"]);

    // Bulk back to nobody and to Semih again: one mail, for the local issue only.
    expect((await admin.post(`/projects/${pid}/issues/bulk`, { ids: [accIssue.id, local.id], patch: { assigneeUserId: null } })).status).toBe(200);
    sent.length = 0;
    expect((await admin.post(`/projects/${pid}/issues/bulk`, { ids: [accIssue.id, local.id], patch: { assigneeUserId: semihId } })).status).toBe(200);
    await settleNotificationMail();
    expect(sent).toHaveLength(1);
    expect(String(sent[0]!.subject)).toContain("Yerel");
  });
});
