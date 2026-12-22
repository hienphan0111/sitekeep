import { expect, it } from "vitest";
import type { BoqElement, EstimateBook, EstimateWork } from "@sitekeep/shared";
import { editBook, saveBook } from "../../src/features/coordination/boq-editor";
import { estimateOptions } from "../../src/features/estimate/ifc-rate";
import { normFromWork, workFromNorm, normPrices, importableWorks } from "../../src/features/estimate/norms";
import { normOptions, suggestRates, planAssignment } from "../../src/features/estimate/norm-suggestions";

const work:EstimateWork={id:"w",group:"g",name:"Xây tường gạch",code:"TEST.01",unit:"100 m²",row:21,quantity:2,
  parts:[{input:"p",usage:100,factor:1.1}],extra:{material:5,equipment:0,machine:0,labor:0}};
function example():EstimateBook {
  return {revision:9,admin:true,editors:[],members:[],
    prices:[{id:"p",name:"Gạch",code:"VL",kind:"material",unit:"m²",source:"quote",price:12000,freight:100,
      supplier:"X",date:"",sheet:"Giá",row:8,versionId:"v1",note:""}],
    groups:[{id:"g",name:"A",overhead:20,profit:10,temporary:0,vat:10,other:0,reference:null,versionId:"v2"}],
    works:[work],norms:[normFromWork(work,"building","Bảng A",["IfcWall"],"n1")]};
}
const wall:BoqElement={guid:"1ABCDEFGHIJKLMNOPQRSTU",name:"Tường gạch 200",type:"Basic Wall",material:"Gạch",
  ifcClass:"IFCWALLSTANDARDCASE",storey:"L1",volume:null,area:23,length:null,lengthFrom:null,
  code:null,manual:false,quantity:null,issue:"unmapped"};
const draft=()=>editBook({revision:4,readers:["reader"],budget:1000000,rates:[],rules:[],overrides:[]});
const options=(b:EstimateBook)=>[...normOptions(b,d=>d),...estimateOptions(b,k=>k)];

it("copies only the recipe, never the imported quantity, row or group, and recalculates with project prices",()=>{
  const b=example(), n=b.norms![0]!;
  expect(n).not.toHaveProperty("row");
  expect(n).not.toHaveProperty("quantity");
  const item=workFromNorm(n,"new-group","new-id");
  expect(item).toEqual({...work,id:"new-id",group:"new-group",row:0,quantity:null});
  item.parts[0]!.usage=999;
  item.extra.material=0;
  expect(n.parts[0]!.usage).toBe(100);
  expect(n.extra.material).toBe(5);
  expect(normPrices(b).get("n1")).toBeCloseTo(1397550);
  b.prices[0]!.price=null;
  expect(normPrices(b).get("n1")).toBeNull();
  expect(suggestRates(wall,options(b))).toEqual([]);
});

it("offers only works with resources, deduplicating repeat imports within discipline",()=>{
  const b=example();
  b.works.push({...work,id:"repeat",quantity:3,row:99},{...work,id:"blank",code:"T2",parts:[]});
  expect(importableWorks(b,"building","g")).toEqual([]);
  expect(importableWorks(b,"mep","g")).toEqual([work]);
  expect(importableWorks(b,"mep","other")).toEqual([]);
});

it("prioritises explicit class matches and explains textual evidence without suggesting raw prices",()=>{
  const rows=suggestRates(wall,options(example()));
  expect(rows.map(r=>r.item.id)).toEqual(["norm:n1","work:w"]);
  expect(rows[0]!.reasons).toEqual(expect.arrayContaining(["ifcClass","material","name"]));
  expect(rows[0]!.quantity).toBe(23);
  expect(rows[0]!.item.source).toContain("#9");
  expect(rows[0]!.item.source).toContain("Bảng A");
  expect(suggestRates({...wall,name:null,material:null,type:null},options(example()))).toHaveLength(2);
});

it("respects classes, measurable unit bases and IFC identity, including MEP and item counts",()=>{
  const b=example();
  const pipe={...wall,ifcClass:"IfcPipeSegment",name:"Ống nước",type:"PPR DN50",material:"PPR",area:null,length:7};
  b.works=[{...work,name:"Lắp ống cấp nước PPR DN50",unit:"10 m"}];
  const [result]=suggestRates(pipe,options(b));
  expect(result?.reasons).toContain("type");
  expect(result?.quantity).toBe(7);
  b.works=[{...work,name:"Bơm tăng áp",unit:"chiếc"}];
  const pump={...pipe,ifcClass:"IfcPump",type:null,name:null,material:null,length:null};
  expect(suggestRates(pump,options(b)).map(row=>row.quantity)).toEqual([1]);
  for (const unit of ["kg","m³","m2","ca","bộ/ca"]) {
    b.works=[{...b.works[0]!,unit}];
    expect(suggestRates(pump,options(b))).toEqual([]);
  }
  for (const change of [{issue:"duplicate" as const},{guid:""},{guid:"0".repeat(22)},{area:null},{area:0}])
    expect(suggestRates({...wall,...change},options(example()))).toEqual([]);
});

it("adds only a selected GUID to a draft, refusing global changes and existing manual assignments",()=>{
  const original=draft(), choice=suggestRates(wall,options(example()))[0]!;
  const plan=planAssignment(original,wall,choice,"a.01");
  if("error" in plan)throw Error(plan.error);
  expect(saveBook(plan.draft)).toMatchObject({revision:4,budget:1000000,rules:[],readers:["reader"],
    overrides:[{guid:wall.guid,code:"A.01"}],rates:[{code:"A.01",unit:"area",price:13976}]});
  expect(original.overrides.size).toBe(0);
  expect(original.rates).toEqual([]);
  expect(planAssignment(plan.draft,wall,choice,"A.02")).toHaveProperty("error");
  const second={...wall,guid:"2ABCDEFGHIJKLMNOPQRSTU"};
  const other=suggestRates(second,options(example()))[0]!;
  const reused=planAssignment(plan.draft,second,other,"A.01");
  if("error" in reused)throw Error(reused.error);
  expect(reused.draft.rates).toHaveLength(1);
  expect(reused.draft.overrides.size).toBe(2);
  plan.rate.price="99";
  expect(planAssignment(plan.draft,second,other,"A.01")).toHaveProperty("error");
  expect(plan.rate.price).toBe("99");
  expect(planAssignment(original,second,choice,"A.02")).toHaveProperty("error");
});

it("keeps variants of a code when resource factors differ and deduplicates identical recipes",()=>{
  const b=example();
  const other={...work,id:"variant",parts:[{...work.parts[0]!,factor:1.25}]};
  b.works.push(other);
  expect(importableWorks(b,"building","g")).toEqual([other]);
  const fresh=normFromWork(other,"mep","New",[],"n2");
  fresh.parts[0]!.factor=4;
  expect(other.parts[0]!.factor).toBe(1.25);
});

it("does not use a conflicting explicit class or suggest work solely on matching material",()=>{
  const b=example();
  b.norms![0]!.ifcClasses=["IfcBeam"];
  b.works=[{...work,name:"Xây gạch",code:"BRICK"}];
  expect(suggestRates({...wall,name:null},options(b))).toHaveLength(0);
  const choice=suggestRates(wall,options(example()))[0]!;
  const full=draft();
  for(let i=0;i<2000;i++)full.overrides.set(String(i),1);
  expect(planAssignment(full,wall,choice,"NEW")).toEqual({error:"mappingLimit"});
  expect(planAssignment(draft(),{...wall,area:90},choice,"NEW")).toEqual({error:"staleElement"});
  expect(planAssignment(draft(),wall,choice,"!")).toEqual({error:"invalid"});
});

it("preserves shared prices and blocks silent replacement even when the rate matches but its source differs",()=>{
  const choice=suggestRates(wall,options(example()))[0]!;
  const book=draft();
  book.rates.push({id:2,code:"X",price:"13976",name:"Other",unit:"area",source:"Other"});
  book.rules.push({rateId:2,ifcClass:"IfcWall",material:"",type:""});
  expect(planAssignment(book,wall,choice,"x")).toEqual({error:"rateConflict"});
  const result=planAssignment(book,wall,choice,"X.02");
  if("error" in result)throw Error(result.error);
  expect(result.draft.rules).toEqual(book.rules);
  expect(result.draft.rates[0]).toEqual(book.rates[0]);
  expect(result.draft.rates[1]!.code).toBe("X.02");
});
