import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../../src/db/index.js";
import { auditLog, users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";
import { hasField, moduleAtLeast } from "../../helpers/modules.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CSV = readFileSync(path.join(here, "../../fixtures", "schedule.csv"));
const PW = "Sifre-1234567";
/** Field writes progress from approved forms from 0.12.0 on (capability `planning.progress`). */
const withField = hasField && moduleAtLeast("field", "0.12.0");

type Activity = { code: string; percentComplete: number | null; actualStart: string | null; actualFinish: string | null; actualQuantity?: number | null };
type Entry = { id: string; activityCode: string; quantity: number; source: string; sourceRef: string | null; problem: string | null };

describe("Progress entries: rollup, import, form approval and the time–distance chart", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-progress-"));
    handle = await openDb("memory://");
    const storage = new LocalStorage(path.join(dataDir, "storage"));
    app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey: Buffer.alloc(32, 7) });
    await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  });

  afterAll(async () => {
    await app.close();
    await handle.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  async function login(email: string) {
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
    expect(res.statusCode, res.body).toBe(200);
    return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  }

  function client(cookie: string) {
    const call = async (method: string, url: string, payload?: unknown) => {
      const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie, "accept-language": "en" }, payload: payload as object });
      return { status: res.statusCode, body: res.body && res.headers["content-type"]?.toString().includes("json") ? res.json() : null, raw: res.rawPayload };
    };
    return {
      get: (u: string) => call("GET", u),
      post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
      put: (u: string, p: unknown) => call("PUT", u, p),
      patch: (u: string, p: unknown) => call("PATCH", u, p),
      del: (u: string) => call("DELETE", u),
      upload: async (url: string, name: string, data: Buffer, fields: Record<string, string> = {}) => {
        const form = new FormData();
        for (const [k, v] of Object.entries(fields)) form.append(k, v);
        form.append("file", new Blob([data]), name);
        const req = new Request("http://x", { method: "POST", body: form });
        const res = await app.inject({
          method: "POST",
          url: `/api/v1${url}`,
          headers: { cookie, "accept-language": "en", "content-type": req.headers.get("content-type")! },
          payload: Buffer.from(await req.arrayBuffer()),
        });
        return { status: res.statusCode, body: res.json() };
      },
    };
  }

  let admin: ReturnType<typeof client>;
  let member: ReturnType<typeof client>;
  let pid: string;
  let baseline: string;
  let current: string;
  const progress = async (sid = current) => (await member.get(`/projects/${pid}/schedules/${sid}/progress`)).body as { entries: Entry[]; batches: { id: string; fileName: string }[]; activities: { activityCode: string; actualQuantity: number; plannedQuantity: number | null }[]; targetScheduleId: string | null; needsVersion: boolean };
  const activity = async (code: string, sid = current) => ((await member.get(`/projects/${pid}/schedules/${sid}/activities`)).body as Activity[]).find((a) => a.code === code)!;
  const manual = (activityCode: string, date: string, quantity: number, kmStart: number | null = 1, kmEnd: number | null = 2) => ({ activityCode, date, quantity, kmStart, kmEnd, unit: "m", note: null });

  it("sets up a programme with a planned quantity and chainages", async () => {
    admin = client(await login("admin@7d.test"));
    await admin.post("/users", { email: "uye@7d.test", name: "Üye", password: PW });
    pid = (await admin.post("/projects", { code: "BHT", name: "Boru hattı" })).body.id;
    expect((await admin.post(`/projects/${pid}/members`, { email: "uye@7d.test" })).status).toBe(200);
    member = client(await login("uye@7d.test"));
    const r = await admin.upload(`/projects/${pid}/schedules`, "program.csv", CSV);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    baseline = r.body.id;
    const basis = { activityCode: "A20", quantity: 100, unit: "m", ratePerDay: null, crews: null, shiftsPerDay: null, hoursPerShift: null, note: null };
    expect((await admin.put(`/projects/${pid}/schedules/${baseline}/duration-basis`, { items: [basis] })).status).toBe(200);
    const loc = await admin.put(`/projects/${pid}/schedules/${baseline}/locations`, {
      items: [
        { activityCode: "A20", kmStart: 0, kmEnd: 10, source: "manual" },
        { activityCode: "A30", kmStart: 10, kmEnd: 20, source: "manual" },
      ],
    });
    expect(loc.status, JSON.stringify(loc.body)).toBe(200);
  });

  it("keeps entries but leaves the baseline alone until a version exists", async () => {
    const before = await activity("A20", baseline);
    expect((await member.post(`/projects/${pid}/schedules/${baseline}/progress/entries`, { entries: [manual("A20", "2026-01-14", 25)] })).status).toBe(403);
    const r = await admin.post(`/projects/${pid}/schedules/${baseline}/progress/entries`, { entries: [manual("A20", "2026-01-14", 25)] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ added: 1, rollup: { needsVersion: true, updated: 0 } });
    expect(await progress(baseline)).toMatchObject({ needsVersion: true, targetScheduleId: null });
    expect(await activity("A20", baseline)).toMatchObject({ percentComplete: before.percentComplete, actualStart: before.actualStart });
  });

  it("rolls the entries into a new version: actual quantity, % of the planned quantity, actual start", async () => {
    const v = await admin.post(`/projects/${pid}/schedules/${baseline}/versions`, {});
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    current = v.body.id;
    expect(await activity("A20")).toMatchObject({ actualQuantity: 25, percentComplete: 25, actualStart: "2026-01-14", actualFinish: null });
    const p = await progress();
    expect(p).toMatchObject({ needsVersion: false, targetScheduleId: current });
    expect(p.activities.find((a) => a.activityCode === "A20")).toMatchObject({ actualQuantity: 25, plannedQuantity: 100 });
    // Recalculating again changes nothing.
    expect((await admin.post(`/projects/${pid}/schedules/${current}/progress/rollup`)).body).toMatchObject({ updated: 0 });

    // A second entry finishes the activity on the day it reaches the planned quantity.
    await admin.post(`/projects/${pid}/schedules/${current}/progress/entries`, { entries: [manual("A20", "2026-01-20", 80, 2, 9)] });
    expect(await activity("A20")).toMatchObject({ actualQuantity: 105, percentComplete: 100, actualFinish: "2026-01-20" });
    // Deleting it rolls back.
    const id = (await progress()).entries.find((e) => e.quantity === 80)!.id;
    expect((await admin.post(`/projects/${pid}/schedules/${current}/progress/entries/delete`, { ids: [id] })).body).toMatchObject({ deleted: 1 });
    expect(await activity("A20")).toMatchObject({ actualQuantity: 25, percentComplete: 25, actualFinish: null });
  });

  const table = (rows: string[][]) => Buffer.from(["Faaliyet Kodu;Tarih;Başlangıç Km;Bitiş Km;Miktar;Birim", ...rows.map((r) => r.join(";"))].join("\n"), "utf8");
  const file = table([
    ["A20", "15.01.2026", "2+000", "3+000", "10", "m"],
    ["NOPE", "15.01.2026", "2+000", "3+000", "10", "m"],
    ["A20", "15.01.2026", "50+000", "51+000", "10", "m"],
    ["A20", "dün", "2+000", "3+000", "10", "m"],
  ]);
  let batchId: string;

  it("previews an import with suggested columns and reports the bad rows", async () => {
    const r = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import/preview`, "uretim.csv", file);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ rowCount: 4, ok: 1, problemCount: 3, missing: [], savedMapping: false, duplicate: null });
    expect(r.body.mapping).toEqual({ activityCode: 0, date: 1, kmStart: 2, kmEnd: 3, quantity: 4, unit: 5 });
    expect(r.body.problems.map((p: { row: number; problem: string }) => [p.row, p.problem])).toEqual([
      [3, "unknown_activity"],
      [4, "outside_range"],
      [5, "invalid_date"],
    ]);
    expect((await member.upload(`/projects/${pid}/schedules/${current}/progress/import/preview`, "uretim.csv", file)).status).toBe(403);
  });

  it("imports the good rows once, refuses the same file again and replaces it on request", async () => {
    const r = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import`, "uretim.csv", file);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ rows: 4, imported: 1, skipped: 3 });
    batchId = r.body.batchId;
    expect(await activity("A20")).toMatchObject({ actualQuantity: 35 });

    const again = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import`, "uretim-kopya.csv", file);
    expect(again.status).toBe(409);
    expect((await admin.upload(`/projects/${pid}/schedules/${current}/progress/import/preview`, "uretim.csv", file)).body.duplicate).toMatchObject({ batchId });
    const replaced = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import`, "uretim.csv", file, { replace: batchId });
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(200);
    expect(replaced.body).toMatchObject({ imported: 1, replaced: 1 });
    batchId = replaced.body.batchId;
    expect(await activity("A20")).toMatchObject({ actualQuantity: 35 });
  });

  it("reuses the saved mapping for a provider's own headers", async () => {
    // Mapped once by hand …
    const odd = Buffer.from("Gün;İş;Yapılan;Kesim başı;Kesim sonu\n2026-01-16;A20;5;4;5\n", "utf8");
    const mapping = JSON.stringify({ activityCode: 1, date: 0, kmStart: 3, kmEnd: 4, quantity: 2, unit: null });
    const r = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import`, "saglayici-1.csv", odd, { mapping });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ imported: 1 });
    // … and found again by header text in another column order.
    const next = Buffer.from("İş;Gün;Kesim sonu;Kesim başı;Yapılan\nA20;2026-01-17;6;5;5\n", "utf8");
    const p = await admin.upload(`/projects/${pid}/schedules/${current}/progress/import/preview`, "saglayici-2.csv", next);
    expect(p.body).toMatchObject({ savedMapping: true, ok: 1, mapping: { activityCode: 0, date: 1, kmStart: 3, kmEnd: 2, quantity: 4 } });
    // Deleting a batch removes its entries.
    expect((await admin.del(`/projects/${pid}/schedule-progress-imports/${r.body.batchId}`)).status).toBe(200);
    expect(await activity("A20")).toMatchObject({ actualQuantity: 35 });
  });

  it("draws the actuals in the time–distance exports", async () => {
    const dxf = await member.get(`/projects/${pid}/schedules/${current}/export?format=dxf`);
    expect(dxf.status).toBe(200);
    const text = dxf.raw.toString("latin1");
    expect(text).toContain("TD-PROGRESS");
    expect(text.split("\n8\nTD-PROGRESS\n").length - 1).toBe(2); // the manual entry and the imported row
    const pdf = await member.get(`/projects/${pid}/schedules/${current}/export?format=pdf&view=td&page=A3`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.toString("latin1", 0, 5)).toBe("%PDF-");
  });

  it("audits imports and rollups", async () => {
    const rows = await handle.db.select({ action: auditLog.action }).from(auditLog).where(and(eq(auditLog.projectId, pid), like(auditLog.action, "schedule.progress%")));
    const actions = new Set(rows.map((r) => r.action));
    for (const a of ["schedule.progress_added", "schedule.progress_deleted", "schedule.progress_imported", "schedule.progress_import_deleted", "schedule.progress_rolled_up"]) expect(actions, a).toContain(a);
  });

  describe.runIf(withField)("from approved Field forms", () => {
    let tplId: string;
    let formId: string;
    const schema = {
      sections: [
        {
          id: "b1",
          title: "Günlük imalat",
          items: [
            {
              id: "imalat",
              type: "table",
              label: "İmalat",
              columns: [
                { id: "faaliyet", label: "Faaliyet", type: "text" },
                { id: "km1", label: "Başlangıç", type: "km" },
                { id: "km2", label: "Bitiş", type: "km" },
                { id: "miktar", label: "Miktar", type: "number", unit: "m" },
              ],
            },
          ],
        },
      ],
    };
    const formEntries = async () => (await progress()).entries.filter((e) => e.source === "form");

    it("marks a template as a progress form", async () => {
      const t = await admin.post(`/projects/${pid}/form-templates`, { code: "GIR", name: "Günlük imalat raporu", numberPattern: "{KOD}-{000}", schema });
      expect(t.status, JSON.stringify(t.body)).toBe(200);
      tplId = t.body.id;
      const mapping = { table: "imalat", activity: "faaliyet", kmStart: "km1", kmEnd: "km2", quantity: "miktar", unit: null, date: null };
      expect((await member.put(`/projects/${pid}/form-templates/${tplId}/progress`, { progress: mapping })).status).toBe(403);
      expect((await admin.put(`/projects/${pid}/form-templates/${tplId}/progress`, { progress: { ...mapping, quantity: "faaliyet" } })).status).toBe(400);
      expect((await admin.put(`/projects/${pid}/form-templates/${tplId}/progress`, { progress: mapping })).status).toBe(200);
      expect((await member.get(`/projects/${pid}/form-templates/${tplId}/progress`)).body).toEqual({ progress: mapping, available: true });
    });

    it("writes entries on approval only, removes them on revoke and follows the corrected form", async () => {
      const f = await member.post(`/projects/${pid}/forms`, { templateId: tplId, formDate: "2026-01-21" });
      expect(f.status, JSON.stringify(f.body)).toBe(200);
      formId = f.body.id;
      const values = { imalat: [{ faaliyet: "A20", km1: 4, km2: 4.4, miktar: 40 }, { faaliyet: "A30", km1: 30, km2: 31, miktar: 5 }] };
      expect((await member.patch(`/projects/${pid}/forms/${formId}`, { values })).status).toBe(200);
      expect((await member.post(`/projects/${pid}/forms/${formId}/submit`)).status).toBe(200);
      expect(await formEntries()).toEqual([]); // submitted is not approved

      expect((await admin.post(`/projects/${pid}/forms/${formId}/close`)).body.status).toBe("closed");
      const written = await formEntries();
      expect(written.map((e) => [e.activityCode, e.quantity, e.sourceRef, e.problem])).toEqual([
        ["A20", 40, f.body.number, null],
        ["A30", 5, f.body.number, "outside_range"], // kept and shown, not counted
      ]);
      expect(await activity("A20")).toMatchObject({ actualQuantity: 75, percentComplete: 75 });

      // Revoke: back to a draft, the entries go.
      expect((await member.post(`/projects/${pid}/forms/${formId}/revoke-approval`, { reason: "Yanlış miktar" })).status).toBe(403);
      expect((await admin.post(`/projects/${pid}/forms/${formId}/revoke-approval`, {})).status).toBe(400);
      const rv = await admin.post(`/projects/${pid}/forms/${formId}/revoke-approval`, { reason: "Yanlış miktar" });
      expect(rv.status, JSON.stringify(rv.body)).toBe(200);
      expect(rv.body.status).toBe("draft");
      expect(await formEntries()).toEqual([]);
      expect(await activity("A20")).toMatchObject({ actualQuantity: 35, percentComplete: 35 });
      expect((await admin.post(`/projects/${pid}/forms/${formId}/revoke-approval`, { reason: "again" })).status).toBe(409);

      // Corrected and approved again: the entries follow the new values, not added twice.
      const fixed = { imalat: [{ faaliyet: "A20", km1: 4, km2: 4.3, miktar: 30 }] };
      expect((await member.patch(`/projects/${pid}/forms/${formId}`, { values: fixed })).status).toBe(200);
      expect((await member.post(`/projects/${pid}/forms/${formId}/submit`)).status).toBe(200);
      expect((await admin.post(`/projects/${pid}/forms/${formId}/close`)).body.status).toBe("closed");
      expect((await formEntries()).map((e) => [e.activityCode, e.quantity])).toEqual([["A20", 30]]);
      expect(await activity("A20")).toMatchObject({ actualQuantity: 65, percentComplete: 65 });

      const audits = await handle.db.select({ action: auditLog.action }).from(auditLog).where(and(eq(auditLog.projectId, pid), eq(auditLog.targetId, formId)));
      expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["form.progress_synced", "form.approval_revoked"]));
    });
  });
});
