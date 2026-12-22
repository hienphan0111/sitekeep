import {expect,it} from "vitest";
import {calculateEstimate} from "../../src/features/estimate/calculate";

function sample(){
  const price={id:"p",name:"Tấm",code:"T",kind:"material" as const,unit:"m²",source:"manual" as const,price:100 as number|null,
    freight:10,note:"",date:"",sheet:"",row:0,versionId:null,supplier:""};
  const group={id:"g",name:"A",overhead:10,other:2,vat:10,profit:5,temporary:1,reference:null,versionId:null};
  const work={id:"w",group:"g",name:"Lắp tấm",code:"C",unit:"m²",quantity:3 as number|null,row:0,
    parts:[{input:"p",usage:2,factor:1.1}],extra:{material:5,labor:0,machine:0,equipment:0}};
  return {prices:[price],groups:[group],works:[work]};
}
it("applies freight, consumption factors, percentage parts, fees and VAT in order",()=>{
  const d=sample(),r=calculateEstimate(d);
  expect(r.works[0]?.unitPrice).toBeCloseTo(254.1);
  expect(r.groups[0]?.direct).toBeCloseTo(762.3);
  expect(r.total).toBe(Math.round(762.3*1.12*1.05*1.1*1.01));
  expect(r.consumption.get("p")).toBeCloseTo(6.6);
  d.prices[0]!.price=200;
  expect(calculateEstimate(d).total).toBeGreaterThan(r.total!);
});
it("never invoices missing prices, missing measurements or unresolved references as zero",()=>{
  const d=sample();
  d.prices[0]!.price=null;
  expect(calculateEstimate(d).total).toBeNull();
  d.prices[0]!.price=0;
  d.prices[0]!.freight=0;
  expect(calculateEstimate(d).total).toBe(0);
  d.works[0]!.quantity=null;
  expect(calculateEstimate(d).total).toBeNull();
  d.works[0]!.quantity=1;
  d.prices=[];
  expect(calculateEstimate(d).total).toBeNull();
});
