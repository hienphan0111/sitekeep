/**
 * Planning's part of the full project export (sitekeep docs/features/PROJECT_EXPORT.md → Planning): every
 * programme version as P6 XER and MS Project XML (the module's own exporters) and as JSON, and per
 * programme what those formats cannot carry (settings, chainage with its source, baselines, 4D links);
 * site progress entries; a project administrator's export leaves out 4D links to files they cannot see
 * (a task team's WIP).
 * Core-side test: copy to sitekeep apps/server/test/modules/planning/ when this version is pinned.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activityLinks, schedules } from "@sitekeephq/sitekeep-ee-planning/internal/schema-tables.js";
import { parseXer } from "@sitekeephq/sitekeep-ee-planning/internal/schedule/xer.js";
import { eq } from "drizzle-orm";
import { PEOPLE, exportZip, install, teamProject, type Install } from "../../helpers/project-export.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CSV = readFileSync(path.join(here, "../../fixtures", "schedule.csv"));

let A: Install;
let P: Awaited<ReturnType<typeof teamProject>>;
let sid: string;
let seriesId: string;

beforeAll(async () => {
  A = await install(PEOPLE);
  P = await teamProject(A, "PLN");
});
afterAll(() => A.close());

describe("Planning in the project export", () => {
  it("sets up a programme with two versions, settings, chainage, 4D links and a progress entry", async () => {
    const pid = P.pid;
    const r = await P.admin.upload(`/projects/${pid}/schedules`, {}, { name: "program.csv", data: CSV });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    sid = r.body.id;
    const again = await P.admin.upload(`/projects/${pid}/schedules`, { seriesId: sid }, { name: "program.csv", data: CSV });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const [s] = await A.handle.db.select().from(schedules).where(eq(schedules.id, sid));
    seriesId = s!.seriesId;
    expect((await P.admin.put(`/projects/${pid}/schedules/${sid}/locations`, { items: [{ activityCode: "A20", kmStart: 1, kmEnd: 2.5, source: "manual" }] })).status).toBe(200);
    const settings = { calendar: { workDays: [1, 2, 3, 4, 5], holidays: ["2026-01-01"], hoursPerDay: 9 }, nearCriticalDays: 5, milestoneTypes: { A40: "contractual" }, assumptions: ["Two shifts"] };
    expect((await P.admin.put(`/projects/${pid}/schedules/${sid}/settings`, settings)).status).toBe(200);
    await A.handle.db.insert(activityLinks).values([
      { projectId: pid, seriesId, activityCode: "A20", kind: "file", targetId: P.secret.fileId },
      { projectId: pid, seriesId, activityCode: "A20", kind: "file", targetId: P.shared.fileId },
      { projectId: pid, seriesId, activityCode: "A20", kind: "ifc_element", targetId: P.secret.versionId, globalIds: ["2g8CxpnGT3qhwr_2jLPk4D"] },
    ]);
    const entry = { activityCode: "A20", date: "2026-01-14", kmStart: 1, kmEnd: 1.5, quantity: 25, unit: "m", note: "Kazı" };
    const added = await P.admin.post(`/projects/${pid}/schedules/${sid}/progress/entries`, { entries: [entry] });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
  });

  it("previews the programme versions", async () => {
    const state = (await P.pelin.get(`/projects/${P.pid}/exports`)).body;
    expect(state.estimate.modules).toEqual(expect.arrayContaining([{ id: "planning", items: 2, bytes: 0, counts: { series: 1, versions: 2 } }]));
  });

  it("writes every version as XER, MSPDI and JSON, and the programme's own data", async () => {
    const x = await exportZip(A, P.pelin, P.pid);
    const m = x.manifest.modules!.find((e) => e.id === "planning")!;
    expect(m).toMatchObject({ schema: "sitekeep.planning-export/1", status: "ok", index: "modules/planning/index.json", counts: { series: 1, versions: 2 } });
    const index = await x.json("modules/planning/index.json");
    expect(index.series).toHaveLength(1);
    const versions = index.series[0].versions;
    expect(versions.map((v: any) => v.version)).toEqual([1, 2]);
    for (const v of versions) for (const p of [v.xer, v.mspdi, v.json]) expect(x.names).toContain(p);

    const xer = await x.text(versions[0].xer);
    expect(xer.startsWith("ERMHDR")).toBe(true);
    const parsed = parseXer(xer);
    expect(parsed.activities.length).toBeGreaterThan(0);
    expect(await x.text(versions[0].mspdi)).toContain("<Project");

    const v1 = await x.json(versions[0].json);
    expect(v1).toMatchObject({ version: 1, sourceType: expect.any(String) });
    expect(v1.activities.map((a: any) => a.code)).toContain("A20");
    expect(v1.dependencies.length).toBeGreaterThan(0);

    const series = await x.json(index.series[0].folder + "/series.json");
    expect(series.settings).toMatchObject({ nearCriticalDays: 5, milestoneTypes: { A40: "contractual" }, assumptions: ["Two shifts"] });
    expect(series.activityLocations).toEqual([expect.objectContaining({ activityCode: "A20", kmStart: 1, kmEnd: 2.5, source: "manual", updatedBy: expect.objectContaining({ email: "admin@7d.test" }) })]);
    // Pelin cannot see the team's WIP: only the link to the published file is in her package.
    expect(series.activityLinks.map((l: any) => [l.kind, l.targetId])).toEqual([["file", P.shared.fileId]]);
    const progress = await x.json("modules/planning/progress-entries.json");
    expect(progress).toMatchObject({ available: true, imports: [], mapping: null });
    expect(progress.entries).toEqual([
      expect.objectContaining({ seriesId, activityCode: "A20", date: "2026-01-14", kmStart: 1, kmEnd: 1.5, quantity: 25, unit: "m", source: "manual", note: "Kazı", createdBy: expect.objectContaining({ email: "admin@7d.test" }) }),
    ]);
    expect(m.counts).toMatchObject({ progressEntries: 1 });
    expect(x.names).toEqual(expect.arrayContaining(["modules/planning/resources.json", "modules/planning/print-templates.json", "modules/planning/README.txt"]));
  });

  it("keeps every 4D link, with the model version's path, in a system administrator's export", async () => {
    const x = await exportZip(A, P.admin, P.pid);
    const index = await x.json("modules/planning/index.json");
    const series = await x.json(index.series[0].folder + "/series.json");
    expect(series.activityLinks).toHaveLength(3);
    const el = series.activityLinks.find((l: any) => l.kind === "ifc_element");
    expect(el).toMatchObject({ globalIds: ["2g8CxpnGT3qhwr_2jLPk4D"] });
    expect(el.versionPath).toMatch(/TEAM-SECRET\.txt$/);
  });
});
