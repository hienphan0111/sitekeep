import { describe, expect, it } from "vitest";
import type { IndexFile } from "../../src/jobs/version-index.js";
import type { ComparePair } from "../../src/model/compare.js";
import { PROP_GEOMETRY, PROP_PLACEMENT } from "../../src/model/diff.js";
import { ModelIndex } from "../../src/model/model-index.js";
import { modelImpact } from "../../src/model/impact.js";

const door = "0MqDoor000000000000001";
const wall = "0MqWall000000000000001";
const pipe = "2PipeAaaaaaaaaaaaaaaB2";
const column = "0MqColumn0000000000001";

function file(): IndexFile {
  return {
    v: 2,
    elements: { [wall]: ["IfcWall", "W1", "a"], [door]: ["IfcDoor", "D1", "b"] },
    keys: ["Pset_DoorCommon.FireRating"], vals: ["EI30", "EI60"],
    storeys: [{ name: "L1", elevation: 0 }, { name: "L2", elevation: 3 }],
    details: { [wall]: [1, 0, -1, -1, "origin", []], [door]: [2, 0, -1, -1, "origin", [0, 0]] },
    geomV: 2, geom: { [wall]: "a", [door]: "b" },
    meshQV: 2, meshQ: {}, measure: {
      [wall]: [3, 15, 5, 3, 0.2, null, null],
      [door]: [0.5, 2, 2, 1, 0.25, 2, "sweep"],
    },
  };
}

function pair(a:IndexFile, b:IndexFile, name="mixed.ifc"): ComparePair {
  const version=(n:number)=>({file:{id:"file",name},version:{id:"v"+n,version:n}} as ComparePair["a"]);
  return { a:version(1), b:version(2), oldIdx:ModelIndex.of(a), newIdx:ModelIndex.of(b), upgrading:false };
}

describe("IFC change impact",()=>{
  it("keeps a simultaneous placement, shape and property change and moves the full quantity between floors",()=>{
    const b=file();
    b.elements[door]![2]="new";
    b.geom![door]="new geometry";
    b.details![door]=[29,1,-1,-1,"shifted",[0,1]];
    b.measure![door]=[0.6,3,3,1,0.2,3,"sweep"];
    const impact=modelImpact(pair(file(),b));
    expect(impact).toMatchObject({unchanged:1,geometryAvailable:true,detailed:true,from:{version:1},to:{version:2}});
    expect(impact.rows).toHaveLength(1);
    expect(impact.rows[0]).toMatchObject({guid:door,kind:"changed",geometry:true,placement:true,properties:true,
      before:{storey:"L1",area:2},after:{storey:"L2",area:3}});
    expect(impact.rows[0]!.changes.map(c=>c.prop)).toEqual(expect.arrayContaining([PROP_GEOMETRY,PROP_PLACEMENT,"Pset_DoorCommon.FireRating"]));
    expect(impact.totals).toMatchObject([
      {discipline:"A",storey:"L1",before:{count:2,volume:3.5,lengthCount:1},after:{count:1,volume:3,lengthCount:0}},
      {discipline:"A",storey:"L2",before:{count:0},after:{count:1,volume:0.6,length:3}},
    ]);
  });

  it("separates placement-only changes from shape-only changes without mutating cached comparison data",()=>{
    const b=file();
    b.details![door]![4]="moved";
    b.elements[door]![2]="new";
    b.geom![wall]="reshaped";
    const p=pair(file(),b);
    const result=modelImpact(p);
    expect(result.rows.find(r=>r.guid===wall)).toMatchObject({geometry:true,placement:false,properties:false});
    expect(result.rows.find(r=>r.guid===door)).toMatchObject({geometry:false,placement:true,properties:false});
    expect(modelImpact(p)).toEqual(result);
  });

  it("uses class fallback, filename role and explicit override, and never assumes missing measures equal zero",()=>{
    const b=file();
    delete b.elements[door];
    b.elements[pipe]=["IfcPipeSegment",null,"p"];
    b.elements[column]=["IFCCOLUMN","C","c"];
    b.measure![pipe]=[null,0,1,1,1,6,"axis"];
    b.measure![column]=[Number.NaN,-2,1,1,1,null,null];
    const r=modelImpact(pair(file(),b));
    expect(r.rows.find(e=>e.guid===door)).toMatchObject({kind:"removed",after:null,discipline:"A"});
    expect(r.rows.find(e=>e.guid===pipe)).toMatchObject({kind:"added",before:null,discipline:"P",after:{volume:null,area:0,length:6}});
    expect(r.totals.find(e=>e.discipline==="P")).toMatchObject({storey:null,after:{count:1,volumeCount:0,areaCount:1,lengthCount:1}});
    expect(r.totals.find(e=>e.discipline==="S")).toMatchObject({after:{areaCount:0,volumeCount:0}});
    const named=pair(file(),b,"DA01-TK-ZZ-01-M3-MEP-0002.ifc");
    expect(modelImpact(named).totals.every(t=>t.discipline==="MEP")).toBe(true);
    expect(modelImpact(named,"M").rows.every(row=>row.discipline==="M")).toBe(true);
  });

  it("recognizes common Vietnamese role codes in the discipline field", () => {
    const r = modelImpact(pair(file(), file(), "DA01-TK-ZZ-01-M3-KC-0001.ifc"));
    expect(r.totals).toMatchObject([{ discipline: "S", before: { count: 2 }, after: { count: 2 } }]);
  });

  it("detects a storey reassignment without movement or changes in the property hash", () => {
    const b = file();
    b.details![wall]![1] = 1;
    const result = modelImpact(pair(file(), b));
    expect(result.rows).toMatchObject([{
      guid: wall, kind: "changed", properties: true, placement: false, geometry: false,
      before: { storey: "L1" }, after: { storey: "L2" },
    }]);
    expect(result.totals).toMatchObject([
      { storey: "L1", before: { count: 2 }, after: { count: 1 } },
      { storey: "L2", before: { count: 0 }, after: { count: 1 } },
    ]);
  });

  it("discards stale geometry and measures while keeping current property data", () => {
    const a = file(), b = file();
    a.geomV = 1;
    a.meshQV = 1;
    b.geom![door] = "new shape";
    b.elements[door]![2] = "changed";
    b.details![door]![5] = [0, 1];
    const result = modelImpact(pair(a, b));
    expect(result.geometryAvailable).toBe(false);
    expect(result.rows).toMatchObject([{
      guid: door, properties: true, geometry: false, placement: false,
      before: { storey: "L1", volume: null, area: null, length: null },
      after: { storey: "L1", volume: 0.5, area: 2, length: 2 },
    }]);
    expect(result.totals[0]?.before).toMatchObject({ count: 2, volumeCount: 0, areaCount: 0, lengthCount: 0 });
  });

  it("withholds quantities and navigation for invalid and duplicate identifiers on both sides",()=>{
    const a=file(), b=file();
    b.elements[door]![2]="duplicate";
    b.ambiguousGuids=[door];
    b.elements["bad-id"]=["IfcDoor","D","d"];
    b.elements["0000000000000000000000"]=["IfcWall","W","e"];
    const r=modelImpact(pair(a,b));
    expect(r.excludedIds).toBe(3);
    expect(r.rows).toHaveLength(3);
    expect(r.rows.every(row=>row.ambiguous && !row.changes.length)).toBe(true);
    expect(r.totals).toMatchObject([{before:{count:1,volume:3},after:{count:1,volume:3}}]);
    expect(r.rows.find(row=>row.guid===door)?.before?.volume).toBeNull();
  });

  it("does not claim shape, location or valid measurements for a version without a detailed index",()=>{
    const b=file();
    b.elements[wall]![2]="new";
    const old={v:1,elements:file().elements};
    const r=modelImpact(pair(old,b));
    expect(r).toMatchObject({detailed:false,geometryAvailable:false});
    expect(r.rows[0]).toMatchObject({geometry:false,placement:false,before:{storey:null,volume:null,length:null}});
    expect(r.totals.find(t=>t.storey===null)?.before).toMatchObject({count:2,volumeCount:0,lengthCount:0});
  });
});
