// Progress from another provider's P6 XER (Planning 0.8.1): preview, quantity sources, cumulative replace
// per provider, same file twice, an older XER refused, audit and rights. Synthetic XER text only.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../../src/db/index.js";
import { auditLog, users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CSV = readFileSync(path.join(here, "../../fixtures", "schedule.csv"));
const PW = "Sifre-1234567";

type Rows = Record<string, string>[];
function xer(tables: Record<string, Rows>, exportDate = "2026-02-01") {
  const out = [`ERMHDR\t19.12\t${exportDate}\tProject\tADMIN\tadmin\tdbxDatabaseNoName\tProject Management\tEUR`];
  for (const [name, rows] of Object.entries(tables)) {
    const fields = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    out.push(`%T\t${name}`, `%F\t${fields.join("\t")}`, ...rows.map((r) => `%R\t${fields.map((f) => r[f] ?? "").join("\t")}`));
  }
  out.push("%E");
  return Buffer.from(out.join("\r\n"), "utf8");
}

/** A provider's status at `dataDate`: A20 physical %, concrete placed on A30, an unknown and an unstarted activity. */
function status(dataDate: string, a20Pct: number, a30Concrete: number, project = "SUB-1") {
  const task = (id: string, code: string, o: Record<string, string>) => ({ task_id: id, proj_id: "1", task_code: code, task_name: code, task_type: "TT_Task", complete_pct_type: "CP_Phys", ...o });
  return xer({
    PROJECT: [{ proj_id: "1", proj_short_name: project, last_recalc_date: `${dataDate} 17:00` }],
    UMEASURE: [{ unit_id: "3", unit_abbrev: "m3", unit_name: "Cubic metre" }],
    RSRC: [{ rsrc_id: "50", rsrc_name: "Concrete C30", rsrc_short_name: "C30", rsrc_type: "RT_Mat", unit_id: "3" }],
    TASK: [
      task("1", "A20", { status_code: "TK_Active", phys_complete_pct: String(a20Pct), act_start_date: "2026-01-12 08:00" }),
      task("2", "A30", { status_code: "TK_Active", phys_complete_pct: "10", act_start_date: "2026-01-15 08:00" }),
      task("3", "A40", { status_code: "TK_NotStart", phys_complete_pct: "0" }),
      task("4", "X-99", { status_code: "TK_Active", phys_complete_pct: "5", act_start_date: "2026-01-13 08:00" }),
    ],
    TASKRSRC: [{ taskrsrc_id: "9", task_id: "2", proj_id: "1", rsrc_id: "50", act_reg_qty: String(a30Concrete), act_ot_qty: "0" }],
  });
}

describe("Progress import from a P6 XER", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-progress-xer-"));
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
      return { status: res.statusCode, body: res.body && res.headers["content-type"]?.toString().includes("json") ? res.json() : null };
    };
    return {
      get: (u: string) => call("GET", u),
      post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
      put: (u: string, p: unknown) => call("PUT", u, p),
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
  let current: string;
  const url = (p: string) => `/projects/${pid}/schedules/${current}/progress${p}`;
  const activity = async (code: string) => ((await member.get(`/projects/${pid}/schedules/${current}/activities`)).body as { code: string; actualQuantity: number | null; percentComplete: number; actualStart: string | null; actualFinish: string | null }[]).find((a) => a.code === code)!;
  const progress = async () => (await member.get(url(""))).body as { entries: { activityCode: string; quantity: number; startDate: string | null; date: string; kmStart: number | null; kmEnd: number | null; sourceRef: string | null }[]; batches: { id: string; kind: string; provider: string | null; dataDate: string | null; fileName: string }[] };

  const first = status("2026-01-20", 40, 12);
  const second = status("2026-01-27", 70, 30);

  it("sets up a programme version with planned quantities and chainages", async () => {
    admin = client(await login("admin@7d.test"));
    await admin.post("/users", { email: "uye@7d.test", name: "Üye", password: PW });
    pid = (await admin.post("/projects", { code: "XER", name: "XER ilerleme" })).body.id;
    expect((await admin.post(`/projects/${pid}/members`, { email: "uye@7d.test" })).status).toBe(200);
    member = client(await login("uye@7d.test"));
    const r = await admin.upload(`/projects/${pid}/schedules`, "program.csv", CSV);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const basis = (activityCode: string, quantity: number, unit: string) => ({ activityCode, quantity, unit, ratePerDay: null, crews: null, shiftsPerDay: null, hoursPerShift: null, note: null });
    expect((await admin.put(`/projects/${pid}/schedules/${r.body.id}/duration-basis`, { items: [basis("A20", 100, "m"), basis("A30", 50, "m3")] })).status).toBe(200);
    const loc = await admin.put(`/projects/${pid}/schedules/${r.body.id}/locations`, {
      items: [
        { activityCode: "A20", kmStart: 0, kmEnd: 10, source: "manual" },
        { activityCode: "A30", kmStart: 10, kmEnd: 20, source: "manual" },
      ],
    });
    expect(loc.status, JSON.stringify(loc.body)).toBe(200);
    const v = await admin.post(`/projects/${pid}/schedules/${r.body.id}/versions`, {});
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    current = v.body.id;
  });

  it("previews an XER: quantity source per row, data date, the activity's chainage, unmatched rows reported", async () => {
    expect((await member.upload(url("/import/preview"), "sub-w03.xer", first)).status).toBe(403);
    const r = await admin.upload(url("/import/preview"), "sub-w03.xer", first);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ kind: "xer", provider: "SUB-1", dataDate: "2026-01-20", dataDateSource: "data_date", quantitySource: "auto", resourceId: "50", rowCount: 4, ok: 2, problemCount: 2, duplicate: null, supersedes: [], newer: null });
    const rows = new Map((r.body.rows as { activityCode: string }[]).map((x) => [x.activityCode, x]));
    expect(rows.get("A20")).toMatchObject({ quantity: 40, unit: "m", quantitySource: "percent", percent: 40, date: "2026-01-20", dateSource: "data_date", startDate: "2026-01-12", kmStart: 0, kmEnd: 10, chainageSource: "activity" });
    expect(rows.get("A30")).toMatchObject({ quantity: 12, unit: "m3", quantitySource: "resource" });
    expect(r.body.problems.map((p: { activityCode: string; problem: string }) => [p.activityCode, p.problem])).toEqual([
      ["A40", "not_started"],
      ["X-99", "unknown_activity"],
    ]);
    // Percent only: A30 from 10 % × 50 m3.
    const pct = await admin.upload(url("/import/preview"), "sub-w03.xer", first, { xer: JSON.stringify({ quantitySource: "percent" }) });
    expect((pct.body.rows as { activityCode: string; quantity: number; quantitySource: string }[]).find((x) => x.activityCode === "A30")).toMatchObject({ quantity: 5, quantitySource: "percent" });
  });

  let firstBatch: string;

  it("imports one entry per activity and rolls up quantity, % and the XER's actual start", async () => {
    const r = await admin.upload(url("/import"), "sub-w03.xer", first);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ kind: "xer", rows: 4, imported: 2, skipped: 2, superseded: 0 });
    firstBatch = r.body.batchId;
    expect(await activity("A20")).toMatchObject({ actualQuantity: 40, percentComplete: 40, actualStart: "2026-01-12" });
    expect(await activity("A30")).toMatchObject({ actualQuantity: 12, percentComplete: 24, actualStart: "2026-01-15" });
    const p = await progress();
    expect(p.entries.map((e) => [e.activityCode, e.quantity, e.date, e.startDate, e.sourceRef])).toEqual(
      expect.arrayContaining([
        ["A20", 40, "2026-01-20", "2026-01-12", "XER 2026-01-20"],
        ["A30", 12, "2026-01-20", "2026-01-15", "XER 2026-01-20"],
      ]),
    );
    expect(p.batches).toEqual([expect.objectContaining({ id: firstBatch, kind: "xer", provider: "SUB-1", dataDate: "2026-01-20" })]);
  });

  it("refuses the same file twice (409) and offers to replace it", async () => {
    expect((await admin.upload(url("/import"), "copy.xer", first)).status).toBe(409);
    expect((await admin.upload(url("/import/preview"), "copy.xer", first)).body.duplicate).toMatchObject({ batchId: firstBatch });
    const again = await admin.upload(url("/import"), "copy.xer", first, { replace: firstBatch });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    firstBatch = again.body.batchId;
    expect(await activity("A20")).toMatchObject({ actualQuantity: 40 });
  });

  it("a newer XER of the provider replaces the earlier one: the actual is the latest to-date value, not a sum", async () => {
    const pv = await admin.upload(url("/import/preview"), "sub-w04.xer", second);
    expect(pv.body).toMatchObject({ duplicate: null, newer: null, supersedes: [expect.objectContaining({ batchId: firstBatch, dataDate: "2026-01-20" })] });
    const r = await admin.upload(url("/import"), "sub-w04.xer", second);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ imported: 2, replaced: 2, superseded: 1 });
    expect(await activity("A20")).toMatchObject({ actualQuantity: 70, percentComplete: 70 });
    expect(await activity("A30")).toMatchObject({ actualQuantity: 30, percentComplete: 60 });
    const p = await progress();
    expect(p.batches.map((b) => [b.fileName, b.dataDate])).toEqual([["sub-w04.xer", "2026-01-27"]]);
    expect(p.entries.filter((e) => e.activityCode === "A20").map((e) => e.quantity)).toEqual([70]);
  });

  it("refuses an XER older than the provider's latest, and keeps other providers apart", async () => {
    const older = status("2026-01-13", 20, 4);
    expect((await admin.upload(url("/import/preview"), "sub-w02.xer", older)).body.newer).toMatchObject({ fileName: "sub-w04.xer" });
    expect((await admin.upload(url("/import"), "sub-w02.xer", older)).status).toBe(409);
    // Another provider's XER does not replace SUB-1's.
    const other = status("2026-01-27", 0, 5, "SUB-2");
    const r = await admin.upload(url("/import"), "sub2.xer", other, { xer: JSON.stringify({ quantitySource: "resource" }) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ imported: 1, superseded: 0 });
    expect(await activity("A30")).toMatchObject({ actualQuantity: 35 });
    expect((await progress()).batches.map((b) => b.provider).sort()).toEqual(["SUB-1", "SUB-2"]);
  });

  it("audits the XER import with its provider, data date and replaced imports", async () => {
    const rows = await handle.db.select({ details: auditLog.details }).from(auditLog).where(and(eq(auditLog.projectId, pid), eq(auditLog.action, "schedule.progress_imported")));
    const xers = rows.map((r) => r.details as Record<string, unknown>).filter((d) => d.kind === "xer");
    expect(xers.find((d) => d.file === "sub-w04.xer")).toMatchObject({ provider: "SUB-1", dataDate: "2026-01-27", imported: 2, quantitySource: "auto", quantityFrom: { resource: 1, percent: 1 }, superseded: [expect.objectContaining({ dataDate: "2026-01-20" })] });
  });
});
