/**
 * Bridges of module kinds (test/modules/platform/bridge-dashboard.test.ts, test/modules/field/bridge-forms.test.ts):
 * an app with a system administrator, signed-in clients, two projects A (source) and B (target) and the people of
 * a bridge: `both` administers A and B (makes the bridge), `memberA` is a plain member of A, `memberB` of B,
 * `outsider` of neither.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { loadedModules } from "../../src/app/modules.js";

export const PW = "Sifre-1234567";

/** The installed module offers this bridge kind (a release before SDK 0.34.0 does not). */
export const hasBridgeKind = (moduleId: string, kind: string): boolean =>
  !!loadedModules.find((m) => m.id === moduleId)?.bridgeKinds?.some((k) => k.kind === kind);

export interface Client {
  get(u: string): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  post(u: string, p?: unknown): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  put(u: string, p: unknown): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  patch(u: string, p: unknown): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  del(u: string): Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
  upload(url: string, fields: Record<string, string>, file: { name: string; data: Buffer }): Promise<{ status: number; body: any }>;
}

export interface BridgeWorld {
  app: FastifyInstance;
  handle: DbHandle;
  admin: Client;
  both: Client;
  memberA: Client;
  memberB: Client;
  outsider: Client;
  A: string;
  B: string;
  C: string;
  ids: Record<"both" | "memberA" | "memberB", string>;
  /** Audit rows of an action: `${projectCode}:${via}`. */
  audits(action: string): Promise<{ project: "A" | "B" | "?"; via: string | undefined; details: Record<string, unknown> }[]>;
  setAdminOfA(who: "both", admin: boolean): Promise<void>;
  close(): Promise<void>;
}

export async function bridgeWorld(prefix: string): Promise<BridgeWorld> {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "sk-bridge-mod-"));
  const handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });

  async function login(email: string): Promise<Client> {
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
    expect(res.statusCode, res.body).toBe(200);
    const cookie = `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
    const call = async (method: string, url: string, payload?: unknown) => {
      const r = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
      let body: any = r.body;
      try {
        body = r.json();
      } catch {
        /* file */
      }
      return { status: r.statusCode, body, headers: r.headers as Record<string, unknown> };
    };
    return {
      get: (u) => call("GET", u),
      post: (u, p) => call("POST", u, p ?? {}),
      put: (u, p) => call("PUT", u, p),
      patch: (u, p) => call("PATCH", u, p),
      del: (u) => call("DELETE", u),
      upload: async (url, fields, file) => {
        const form = new FormData();
        for (const [k, v] of Object.entries(fields)) form.append(k, v);
        form.append("file", new Blob([file.data]), file.name);
        const req = new Request("http://x", { method: "POST", body: form });
        const r = await app.inject({ method: "POST", url: `/api/v1${url}`, headers: { cookie, "content-type": req.headers.get("content-type")! }, payload: Buffer.from(await req.arrayBuffer()) });
        return { status: r.statusCode, body: r.json() };
      },
    };
  }

  const admin = await login("admin@7d.test");
  for (const k of ["both", "membera", "memberb", "outsider"]) expect((await admin.post("/users", { email: `${k}@${prefix}.test`, name: k, password: PW })).status).toBe(200);
  const A = (await admin.post("/projects", { code: `${prefix.toUpperCase()}A`, name: "Delivery team A" })).body.id as string;
  const B = (await admin.post("/projects", { code: `${prefix.toUpperCase()}B`, name: "Oversight B" })).body.id as string;
  const C = (await admin.post("/projects", { code: `${prefix.toUpperCase()}C`, name: "Other C" })).body.id as string;
  await admin.post(`/projects/${A}/members`, { email: `both@${prefix}.test`, isProjectAdmin: true });
  await admin.post(`/projects/${B}/members`, { email: `both@${prefix}.test`, isProjectAdmin: true });
  await admin.post(`/projects/${A}/members`, { email: `membera@${prefix}.test` });
  await admin.post(`/projects/${B}/members`, { email: `memberb@${prefix}.test` });
  const members = (await admin.get(`/projects/${A}/members`)).body as { userId: string; email: string }[];
  const bMembers = (await admin.get(`/projects/${B}/members`)).body as { userId: string; email: string }[];
  const ids = {
    both: members.find((m) => m.email === `both@${prefix}.test`)!.userId,
    memberA: members.find((m) => m.email === `membera@${prefix}.test`)!.userId,
    memberB: bMembers.find((m) => m.email === `memberb@${prefix}.test`)!.userId,
  };
  expect((await admin.put("/admin/privacy/connections/project_bridges", { enabled: true })).status).toBe(200);

  return {
    app,
    handle,
    admin,
    both: await login(`both@${prefix}.test`),
    memberA: await login(`membera@${prefix}.test`),
    memberB: await login(`memberb@${prefix}.test`),
    outsider: await login(`outsider@${prefix}.test`),
    A,
    B,
    C,
    ids,
    async audits(action) {
      const rows = await handle.db.select().from(auditLog).where(and(eq(auditLog.action, action)));
      return rows.map((r) => ({
        project: r.projectId === A ? ("A" as const) : r.projectId === B ? ("B" as const) : ("?" as const),
        via: (r.details as { via?: string } | null)?.via,
        details: (r.details ?? {}) as Record<string, unknown>,
      }));
    },
    async setAdminOfA(_who, isProjectAdmin) {
      const r = await admin.patch(`/projects/${A}/members/${ids.both}`, { isProjectAdmin });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    async close() {
      await app.close();
      await handle.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
