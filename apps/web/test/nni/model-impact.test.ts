import { expect, it } from "vitest";
import type { ModelImpactRow, ImpactSum } from "@sitekeep/shared";
import { measurements, matchesChange, modelPairs, viewerLink } from "../../src/features/coordination/model-impact";

const full:ImpactSum={count:2,volume:2.7,volumeCount:2,length:0,lengthCount:0,area:10,areaCount:1};
const none:ImpactSum={...full,count:0,volume:0,volumeCount:0,area:0,areaCount:0};

it("does not subtract missing measures or report partial values as totals",()=>{
  expect(measurements(full,none,"area")).toEqual([null,0,null]);
  expect(measurements(none,full,"length")).toEqual([0,null,null]);
  expect(measurements(full,{...full,volume:3.3},"volume")).toEqual([2.7,3.3,0.6]);
  expect(measurements(full,none,"count")).toEqual([2,0,-2]);
});

it("groups IFCs by file identity and orders versions newest first",()=>{
  const v=(fileId:string,version:number,fileName="same.ifc")=>({fileId,version,fileName});
  expect(modelPairs([v("1",1),v("2",2),v("3",1,"X.rvt"),v("3",2,"X.rvt"),v("1",3)]))
    .toEqual([[v("1",3),v("1",1)]]);
});

const side={discipline:"S",area:null,length:null,volume:2.7} as const;
const row:ModelImpactRow={kind:"changed",name:"Wall",guid:"x",ifcClass:"IfcWall",discipline:"S",storey:"L2",
  geometry:true,placement:true,properties:true,ambiguous:false,before:{...side,storey:"L1"},after:{...side,storey:"L2"},
  changes:[{prop:"FireRating",from:"30",to:"60"}]};
it("finds a moved element on either floor and by a simultaneous attribute change",()=>{
  expect(matchesChange(row,"all","geometry","L1","fire")).toBe(true);
  expect(matchesChange(row,"changed","properties","L2","IFCWALL")).toBe(true);
  expect(matchesChange(row,"added","all","L1","")).toBe(false);
  expect(matchesChange(row,"all","all","L3","")).toBe(false);
  expect(matchesChange({...row,before:null},"all","all",null,"")).toBe(false);
});
it("focuses removed objects in the right comparison and blocks ambiguous identifiers",()=>{
  const link=viewerLink("pid","v1","v2",{...row,guid:"a$b",kind:"removed"})!;
  const query=new URL(link,"http://localhost").searchParams;
  expect(query.get("v")).toBe("v2,v1");
  expect(query.get("cmp")).toBe("v1,v2");
  expect(query.get("focusChange")).toBe("a$b");
  expect(query.get("changeKind")).toBe("removed");
  expect(viewerLink("pid","v1","v2",{...row,ambiguous:true})).toBeNull();
});
