import { describe, expect, it } from "vitest";
import { checkDesignTargets } from "../../src/coordination/change-verification.js";
import type { IndexFile } from "../../src/jobs/version-index.js";
import type { ComparePair } from "../../src/model/compare.js";
import { ModelIndex } from "../../src/model/model-index.js";

const wall = "3vB2YO$MX4xv5uCqZZG0A1";
const slab = "1pPHnf7cXCpPsNEnQf8_A3";
const door = "0MqDoor000000000000001";
const change = { guid: wall, kind: "changed" } as const;
const addition = { guid: slab, kind: "added" } as const;
const removal = { guid: door, kind: "removed" } as const;

function file(): IndexFile {
  return {
    v: 2, ambiguousGuids: [],
    elements: { [wall]: ["IfcWall", "W1", "a"], [slab]: ["IfcSlab", "S1", "b"] },
    keys: ["Pset_WallCommon.FireRating"], vals: ["REI90", "REI60", "Concrete", "Brick", "Ext"],
    storeys: [{ name: "L1", elevation: 0 }, { name: "L2", elevation: 3 }],
    details: { [wall]: [5, 0, 4, 2, "origin", [0, 0]], [slab]: [6, 0, -1, -1, "origin", []] },
    geomV: 2, geom: { [wall]: "a", [slab]: "b" },
  };
}

function pair(before = file(), after = file()): ComparePair {
  const version = (n: number, f: IndexFile) => ({
    file: { id: "same-file", name: "building.ifc" },
    version: { id: "v" + n, version: n, derivativeStatus: "ready",
      ifcSummary: { projectGuid: "0YvctVUKr0kugbFTf53O9A", elementCount: Object.keys(f.elements).length } },
  } as ComparePair["a"]);
  return { a: version(2, before), b: version(3, after), oldIdx: ModelIndex.of(before), newIdx: ModelIndex.of(after), upgrading: false };
}

describe("IFC design change verification", () => {
  it("checks approved targets in order by GlobalId, even after express ids are renumbered", () => {
    const next = file();
    next.details![wall]![0] = 401;
    expect(checkDesignTargets(pair(file(), next), [addition, removal, change])).toEqual([
      { guid: slab, result: "matched", reason: "retained" },
      { guid: door, result: "matched", reason: "removed" },
      { guid: wall, result: "matched", reason: "retained" },
    ]);
  });

  it.each<[string, (f: IndexFile) => void]>([
    ["shape", f => { f.geom![wall] = "new shape"; }],
    ["attributes", f => { f.elements[wall]![2] = "new hash"; }],
    ["class", f => { f.elements[wall]![0] = "IfcColumn"; }],
    ["name", f => { f.elements[wall]![1] = "W2"; }],
    ["storey", f => { f.details![wall]![1] = 1; }],
    ["type", f => { f.details![wall]![2] = -1; }],
    ["material", f => { f.details![wall]![3] = 3; }],
    ["placement", f => { f.details![wall]![4] = "moved"; }],
    ["property", f => { f.details![wall]![5] = [0, 1]; }],
  ])("detects an isolated change in %s without affecting the other target", (_, edit) => {
    const next = file();
    edit(next);
    expect(checkDesignTargets(pair(file(), next), [change, addition])).toEqual([
      { guid: wall, result: "different", reason: "modified" },
      { guid: slab, result: "matched", reason: "retained" },
    ]);
  });

  it("flags a removed object that reappears, and does not confirm a missing retained object", () => {
    const next = file();
    delete next.elements[wall];
    delete next.details![wall];
    delete next.geom![wall];
    next.elements[door] = ["IfcDoor", "D", "hash"];
    next.details![door] = [7, 1, -1, -1, "origin", []];
    next.geom![door] = "door";
    expect(checkDesignTargets(pair(file(), next), [change, removal])).toEqual([
      { guid: wall, result: "uncertain", reason: "missing" },
      { guid: door, result: "different", reason: "returned" },
    ]);
  });

  it("treats invalid or duplicated GlobalIds on either revision as ambiguous", () => {
    for (const side of ["oldIdx", "newIdx"] as const) {
      const p = pair();
      p[side].file.ambiguousGuids = [wall];
      const results = checkDesignTargets(p, [change, addition, { ...removal, guid: "0000000000000000000000" },
        { ...change, guid: "invalid" }]);
      expect(results[1]).toEqual({ guid: slab, result: "matched", reason: "retained" });
      expect(results.filter((_, i) => i !== 1).every(r => r.result === "uncertain" && r.reason === "ambiguous")).toBe(true);
    }
  });

  it.each<[string, (p: ComparePair) => void]>([
    ["different file", p => { p.b.file.id = "other"; }],
    ["older version", p => { p.b.version.version = 1; }],
    ["different IfcProject", p => { p.b.version.ifcSummary!.projectGuid = "another"; }],
    ["failed derivative", p => { p.b.version.derivativeStatus = "failed"; }],
    ["index still upgrading", p => { p.upgrading = true; }],
    ["legacy index", p => { delete p.oldIdx.file.ambiguousGuids; }],
    ["no geometry format", p => { p.newIdx.file.geomV = 1; }],
    ["missing details", p => { delete p.newIdx.file.details; }],
  ])("declines to verify against an unreliable export (%s)", (_, edit) => {
    const p = pair();
    edit(p);
    expect(checkDesignTargets(p, [change, removal])).toEqual([
      { guid: wall, result: "uncertain", reason: "incomplete" },
      { guid: door, result: "uncertain", reason: "incomplete" },
    ]);
  });

  it.each<[string, (f: IndexFile) => void]>([
    ["missing geometry", f => { delete f.geom![wall]; }],
    ["missing details", f => { delete f.details![wall]; }],
    ["empty placement hash", f => { f.details![wall]![4] = ""; }],
    ["empty property hash", f => { f.elements[wall]![2] = ""; }],
    ["incomplete key/value", f => { f.details![wall]![5] = [0]; }],
    ["bad property reference", f => { f.details![wall]![5] = [0, 500]; }],
    ["bad storey reference", f => { f.details![wall]![1] = 500; }],
  ])("never treats unreadable data as a known design decision (%s)", (_, edit) => {
    const next = file();
    edit(next);
    expect(checkDesignTargets(pair(file(), next), [change])).toEqual([
      { guid: wall, result: "uncertain", reason: "incomplete" },
    ]);
  });

  it("checks project units and storey elevation outside the geometry and property hashes", () => {
    const approved = file(), next = file();
    approved.units = next.units = { length: 1, area: 1, volume: 1 };
    next.storeys![0]!.elevation = 1;
    expect(checkDesignTargets(pair(approved, next), [change])[0]?.reason).toBe("modified");
    const scaled = { ...file(), units: { length: 0.001, area: 1, volume: 1 } };
    expect(checkDesignTargets(pair(approved, scaled), [change])[0]?.reason).toBe("modified");
  });

  it("does not infer a successful deletion from a model with no readable geometry in common", () => {
    const damaged = file();
    damaged.geom = {};
    expect(checkDesignTargets(pair(file(), damaged), [removal])).toEqual([
      { guid: door, result: "uncertain", reason: "incomplete" },
    ]);
  });

  it("accepts indexed-only positive evidence but needs an independent element count to confirm absence", () => {
    const p = pair();
    p.b.version.ifcSummary = null;
    p.b.version.derivativeStatus = "none";
    expect(checkDesignTargets(p, [change, removal])).toEqual([
      { guid: wall, result: "matched", reason: "retained" },
      { guid: door, result: "uncertain", reason: "incomplete" },
    ]);
  });

  it("does not verify a deletion against an incomplete, empty, wholly renumbered, or inconsistent export", () => {
    const missingId = pair();
    missingId.b.version.ifcSummary!.elementCount++;
    const renamed = file();
    for (const id of [wall, slab]) {
      const other = id.slice(0, -1) + "9";
      renamed.elements[other] = renamed.elements[id]!;
      renamed.details![other] = renamed.details![id]!;
      renamed.geom![other] = renamed.geom![id]!;
      delete renamed.elements[id];
      delete renamed.details![id];
      delete renamed.geom![id];
    }
    const empty = pair(file(), { ...file(), elements: {}, details: {}, geom: {} });
    const corrupt = pair();
    delete corrupt.newIdx.file.details![wall];
    for (const p of [missingId, empty, pair(file(), renamed), corrupt]) {
      expect(checkDesignTargets(p, [removal])).toEqual([{ guid: door, result: "uncertain", reason: "incomplete" }]);
    }
    expect(checkDesignTargets(pair(), [{ ...removal, guid: wall }])[0]?.result).toBe("uncertain");
  });
});
