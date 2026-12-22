import { describe, expect, it } from "vitest";
import type { IfcScanModel, IfcScanPair } from "@sitekeep/shared";
import { clashGroups, designQuality, compareScans, compatibleScans, issueKey, summarizeRows, disciplineFor, groupPairs, pairViewpoint, matchKey } from "../../src/features/coordination/ifc-scan";

const models: IfcScanModel[] = ["MEP", "A", "S"].map((discipline, i) => ({
  discipline: discipline as IfcScanModel["discipline"], fileId: "f" + i, versionId: "v" + i, version: 1, fileName: i + ".ifc",
}));
const side = (model: number) => ({ model, globalId: "g" + model, name: null, ifcClass: "IfcWall", storey: null, system: null });
const hit: IfcScanPair = { a: side(0), b: side(1), distance: -0.2, point: [4, 8, 5] };

describe("IFC coordination", () => {
  it("reads the role token instead of matching a zone or a project code", () => {
    expect(disciplineFor("DA01-TK-S-01-M3-A-0002.ifc")).toBe("A");
    expect(disciplineFor("DA01-TK-A-01-M3-M-0002.ifc")).toBe("M");
    expect(disciplineFor("MEP-Model.ifc")).toBe("MEP");
    expect(disciplineFor("ARC-Model.ifc")).toBe("A");
    expect(disciplineFor("unspecified.ifc")).toBe("Other");
  });
  it("groups by unordered discipline pair and retains original result indices", () => {
    const groups = groupPairs(models, [hit, { ...hit, b: side(2) }, { ...hit, a: hit.b, b: hit.a }]);
    expect(groups.map(g => g.indices)).toEqual([[0, 2], [1]]);
    expect(groups[0]?.disciplines).toEqual(["A", "MEP"]);
  });
  it("keeps the exact two versions, IFC IDs and Z-up intersection in the saved issue", () => {
    const view = pairViewpoint(models, hit);
    expect(view.fileVersionIds).toEqual(["v0", "v1"]);
    expect(view.camera.target).toEqual([4, 5, -8]);
    expect(view.selection).toEqual(["g0", "g1"]);
    expect(matchKey(view)).toEqual(matchKey(pairViewpoint(models, { ...hit, a: hit.b, b: hit.a })));
    expect(matchKey(view)).not.toEqual(matchKey({ ...view, fileVersionIds: ["v0", "new"] }));
    expect(matchKey(view)).not.toEqual(matchKey({ ...view, selection: ["g1", "g0"] }));
  });
});

describe("IFC scan lifecycle", () => {
  const make = (id: string, pairs: IfcScanPair[], list = models) => ({
    id, models: list, pairs, count: pairs.length, status: "done" as const, createdAt: "2026-01-0" + id,
    type: "clearance" as const, toleranceMm: 50, watching: false, autoSourceId: null, decisions: [], canWatch: true, error: null,
  });
  const old = make("1", [hit, { ...hit, b: side(2) }]);
  const current = make("2", [{ ...hit, a: side(1), b: side(0) }, { ...hit, a: side(1), b: side(2) }],
    models.map(m => ({ ...m, versionId: m.versionId + "new" })));
  it("classifies changed versions and keeps the original viewer indices for resolved pairs", () => {
    const rows = compareScans(current, old);
    expect(rows.map(r => [r.state, r.report.id, r.index])).toEqual([["persisting","2",0],["added","2",1],["resolved","1",1]]);
    expect(compareScans(make("3", []), old).every(r => r.state === "resolved")).toBe(true);
    expect(compareScans(old, null).every(r => r.state === "baseline")).toBe(true);
    expect(issueKey(pairViewpoint(models,hit),new Map(models.map(m => [m.versionId,m.fileId])))).toBe(rows[0]?.key);
  });
  it("does not compare different rules, newer reports, failed scans or unrelated files", () => {
    expect(compatibleScans(current, [old, current, make("3", []), { ...old, toleranceMm: 10 },
      { ...old, status: "failed" }, { ...old, type: "hard" }, { ...old, models: models.slice(1) }])).toEqual([old]);
  });
  it("compares effective limits by file even if the model order changes", () => {
    const matrix = { "A/MEP": 40, "S/MEP": null };
    const same = { ...old, matrix, models: [...models].reverse() };
    const different = { ...old, matrix: { ...matrix, "A/MEP": 10 } };
    expect(compatibleScans({ ...current, matrix }, [old, same, different])).toEqual([same]);
    expect(compatibleScans({ ...current, matrix: { "A/MEP": 50 } }, [old])).toEqual([old]);
  });
  it("separates the geometric status from actual Issue closure and overdue dates", () => {
    const stats = summarizeRows([
      { unit: "MEP", discipline: "A × M", issue: { status: "closed", dueDate: "2025-12-22" } },
      { unit: "MEP", discipline: "A × M", issue: { status: "open", dueDate: "2025-12-22" } },
      { unit: "-", discipline: "A × S", issue: undefined },
    ], "2026-01-01");
    expect(stats.byUnit.get("MEP")).toEqual({ total: 2, linked: 2, closed: 1, overdue: 1 });
    expect(stats.byDiscipline.get("A × S")?.linked).toBe(0);
  });
});

it("counts distinct affected elements per design team and excludes accepted and excluded pairs", () => {
  const list = models.map((m,i) => ({...m, companyId: i === 2 ? "X" : "Y", elementCount: 5}));
  const report = { models:list, toleranceMm:50, pairs:[hit,{...hit,b:side(2)}] };
  const quality = designQuality(report, new Map());
  expect(quality.get("Y")).toMatchObject({total:10, affected:2, pending:2, percent:80});
  expect(quality.get("X")).toMatchObject({total:5, affected:1, pending:1, percent:80});
  const reviewed = designQuality(report, new Map([[0,"accepted"],[1,"excluded"]]));
  expect(reviewed.get("Y")?.percent).toBe(100);
  expect(designQuality({...report,models},new Map()).get("")?.percent).toBeNull();
});

it("does not award a perfect KPI to a team outside the enabled pairs", () => {
  const list = models.map(m => ({ ...m, companyId: m.discipline, elementCount: 3 }));
  const matrix = { "A/S": null, "S/MEP": null };
  const quality = designQuality({ models: list, toleranceMm: 10, matrix, pairs: [hit] }, new Map());
  expect([...quality.keys()].sort()).toEqual(["A", "MEP"]);
  expect(quality.get("MEP")?.percent).toBe(66.7);
});

it("groups shared elements transitively within one discipline pair and keeps file-scoped IDs",()=>{
  const item=(model:number,globalId:string)=>({...side(model),globalId});
  const edge=(a:string,b:string,model=1)=>({...hit,a:item(0,a),b:item(model,b)});
  const groups=clashGroups(models,[edge("p","wall"),edge("q","slab"),edge("wall","p"),edge("p","slab"),edge("p","wall",2)]);
  expect(groups).toEqual([
    {key:"A/MEP",indices:[0,1,3],elements:4},
    {key:"A/MEP",indices:[2],elements:2},
    {key:"S/MEP",indices:[4],elements:2},
  ]);
});
