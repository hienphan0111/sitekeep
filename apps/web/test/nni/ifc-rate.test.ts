import { expect, it } from "vitest";
import type { EstimateBook } from "@sitekeep/shared";
import { editBook, saveBook } from "../../src/features/coordination/boq-editor";
import { estimateOptions, planRate, unitScale } from "../../src/features/estimate/ifc-rate";

function example():EstimateBook {
  return {revision:12,admin:true,editors:[],members:[],
    prices:[{id:"p",name:"Tấm",code:"V1",kind:"material",unit:"m²",source:"quote",price:12000,freight:100,
      supplier:"X",date:"",sheet:"Giá tháng",row:8,versionId:"v1",note:""}],
    groups:[{id:"g",name:"Sàn",overhead:20,profit:10,temporary:0,vat:10,other:0,reference:null,versionId:"v2"}],
    works:[{id:"w",name:"Lắp tấm",code:"A.01",unit:"100m2",group:"g",quantity:2,row:6,
      parts:[{input:"p",usage:100,factor:1.1}],extra:{material:5,equipment:0,machine:0,labor:0}}]};
}
const draft=()=>editBook({revision:4,readers:["reader"],budget:1000000,
  rates:[{name:"Tấm cũ",code:"A.01",unit:"area",source:"Cũ",price:5000}],
  rules:[{ifcClass:"IfcSlab",type:"",material:"",code:"A.01"}],overrides:[{guid:"GUID",code:"A.01"}]});

it("recognizes explicit quantity bases, rejecting ambiguous units",()=>{
  expect(unitScale("100 m²")).toEqual({unit:"area",scale:100});
  expect(unitScale("10m3")).toEqual({unit:"volume",scale:10});
  expect(unitScale("100m")).toEqual({unit:"length",scale:100});
  expect(unitScale("Cái")).toEqual({unit:"count",scale:1});
  for(const unit of ["tấn","kg","ca","m2/m","0m","1.000 m","100","bộ/ca"]) expect(unitScale(unit)).toBeUndefined();
});

it("previews one work at the direct unit price including freight, factors and extra costs, divided by the work basis",()=>{
  const [work]=estimateOptions(example(),k=>k);
  const original=draft();
  const plan=planRate(original,work!," a.01 ");
  if("error" in plan)throw Error(plan.error);
  expect(plan.previous?.price).toBe("5000");
  expect(plan.rate).toMatchObject({code:"A.01",name:"Tấm cũ",unit:"area",price:"13976",id:0});
  expect(plan.rate.source).toContain("Giá tổng hợp");
  expect(plan.rate.source).toContain("v2");
  expect(plan.rate.source).toContain("100m2");
  expect(plan.rate.source).toContain("#12");
  expect(saveBook(plan.draft)).toMatchObject({budget:1000000,readers:["reader"],
    rules:[{code:"A.01"}],overrides:[{code:"A.01"}],rates:[{price:13976}]});
  expect(original.rates[0]!.price).toBe("5000");
});

it("appends only the chosen price with provenance, with no live reference to future edits",()=>{
  const data=example();
  const selected=estimateOptions(data,k=>k)[1]!;
  const original=draft();
  const plan=planRate(original,selected,"vl-01");
  if("error" in plan)throw Error(plan.error);
  data.prices[0]!.price=17;
  expect(plan.draft.rates).toHaveLength(2);
  expect(plan.rate).toMatchObject({code:"VL-01",price:"12100",unit:"area",id:1});
  expect(plan.rate.source).toContain("Giá tháng");
  expect(plan.rate.source).toContain("v1");
  expect(plan.rate.source).toContain("8");
  expect(original.rates).toHaveLength(1);
});

it("blocks mismatched measures, duplicate or invalid codes and absent rates, but keeps confirmed zero",()=>{
  const data=example(), book=draft();
  const row=estimateOptions(data,k=>k)[1]!;
  expect(planRate(book,{...row,unit:"m3"},"A.01")).toHaveProperty("error");
  expect(planRate(book,{...row,unit:"ca"},"MAY")).toHaveProperty("error");
  expect(planRate(book,row,"Lỗi mã")).toHaveProperty("error");
  expect(planRate({...book,rates:[...book.rates,...book.rates]},row,"A.01")).toHaveProperty("error");
  data.prices[0]!.price=null;
  for(const option of estimateOptions(data,k=>k)) expect(planRate(book,option,"B")).toHaveProperty("error");
  data.prices[0]!.price=0;data.prices[0]!.freight=0;
  expect(planRate(book,estimateOptions(data,k=>k)[1]!,"B")).toMatchObject({rate:{price:"0"}});
});
