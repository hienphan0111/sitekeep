import { describe, expect, it } from "vitest";
import type { IfcScanModel, IfcScanPair } from "@sitekeep/shared";
import { disciplineFor, groupPairs, pairViewpoint, matchKey } from "../../src/features/coordination/ifc-scan";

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
