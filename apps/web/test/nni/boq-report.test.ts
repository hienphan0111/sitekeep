import { expect,it } from "vitest";
import type { BoqLine } from "@sitekeep/shared";
import { budgetPosition, compareLines, groupModels, reportUrl } from "../../src/features/coordination/boq-report";

const wall:BoqLine={name:"Tường",code:"KT-1",source:"",unit:"volume",price:2000,count:1,quantity:0.2,amount:400};
it("keeps an unpriced item unknown while absent elements count as zero in a revision pair",()=>{
  const missing={...wall,code:"KT-2",price:null,amount:null};
  const result=compareLines([wall],[missing]);
  expect(result).toMatchObject([
    {code:"KT-1",beforeQuantity:0.2,afterQuantity:0,delta:-400},
    {code:"KT-2",beforeQuantity:0,afterQuantity:0.2,delta:null},
  ]);
  expect(compareLines(null,[wall])[0]).toMatchObject({beforeQuantity:null,delta:null});
  expect(compareLines([wall],[{...wall,quantity:null,amount:null}])[0]?.afterQuantity).toBeNull();
});
it("distinguishes zero budgets, incomplete quotes and overruns",()=>{
  expect(budgetPosition(0,100)).toEqual({remaining:-100,percent:null});
  expect(budgetPosition(100,125)).toEqual({remaining:-25,percent:125});
  expect(budgetPosition(100,0)).toEqual({remaining:100,percent:0});
  expect(budgetPosition(null,70)).toBeNull();
  expect(budgetPosition(100,null)).toBeNull();
});
it("allows one IFC revision and splits files even with matching names",()=>{
  const f=(fileId:string,version:number,fileName="A.IFC")=>({fileId,version,fileName});
  expect(groupModels([f("a",2),f("b",1),f("a",3),f("x",2,"a.rvt")])).toEqual([[f("a",3),f("a",2)],[f("b",1)]]);
});
it("keeps request scope and exact compared revisions together in a link",()=>{
  const url=new URL(reportUrl("pid","new","old","dcr"),"http://localhost");
  expect(Object.fromEntries(url.searchParams)).toEqual({to:"new",from:"old",changeId:"dcr"});
  expect(reportUrl("pid","new")).toBe("/projects/pid/coordination/boq?to=new");
});
