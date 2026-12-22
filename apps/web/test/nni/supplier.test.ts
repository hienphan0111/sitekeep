import {expect,it} from "vitest";
import type {EstimateData,InputPrice,PriceEvent} from "@sitekeep/shared";
import {calculateEstimate,zero} from "../../src/features/estimate/calculate";
import {canCompare,delivered,exactMatch,monthlyChanges,observations,priceDifference,previewSource} from "../../src/features/estimate/supplier";

const price=(patch:Partial<InputPrice>={}):InputPrice=>({
  id:"a",kind:"material",name:"Tấm A",code:"A01",unit:"m²",price:100,freight:20,source:"quote",supplier:"A",
  date:"2026-01-02",note:"",versionId:null,sheet:"",row:0,...patch,
});
const event=(revision:number,p:InputPrice,kind:PriceEvent["event"]="added"):PriceEvent=>({
  revision,price:p,event:kind,changedAt:"2026-04-01T00:00:00Z",
});

it("requires matching code, specification, kind and unit for automatic comparisons",()=>{
  const base=price();
  expect(exactMatch(base,price({name:" tấm  A ",code:"a01 ",unit:"M2",supplier:"B"}))).toBe(true);
  for(const patch of [{name:"Tấm B"},{code:"A02"},{code:""}]){
    expect(exactMatch(base,price(patch))).toBe(false);
    expect(canCompare(base,price(patch))).toBe(true);
  }
  expect(canCompare(base,price({kind:"labor"}))).toBe(false);
  expect(canCompare(base,price({unit:"100m²"}))).toBe(false);
  expect(exactMatch(price({code:""}),price({code:""}))).toBe(true);
});

it("includes freight but preserves missing and zero rates and avoids division by zero",()=>{
  expect(delivered(price())).toBe(120);
  expect(delivered(price({price:null}))).toBeNull();
  expect(delivered(price({price:0}))).toBe(20);
  expect(priceDifference(120,90)).toEqual({delta:-30,percent:-25});
  expect(priceDifference(0,10)).toEqual({delta:10,percent:null});
  expect(priceDifference(null,0)).toEqual({delta:null,percent:null});
});

it("keeps separate observations, archived prices and deletion provenance without duplicating current prices",()=>{
  const jan=price(),next=price({date:"2026-02-15",price:90}),other=price({id:"b",supplier:"B"});
  const gone=price({id:"c",supplier:"C",price:0});
  const events=[event(4,gone,"removed"),event(3,next,"updated"),event(2,gone),event(2,other),event(1,jan)];
  const rows=observations([next,other],events,[]);
  expect(rows).toHaveLength(4);
  expect(rows.filter(r=>r.current).map(r=>r.price.id).sort()).toEqual(["a","b"]);
  expect(rows.find(r=>r.price.price===90)).toMatchObject({date:next.date,revision:3,current:true});
  expect(rows.find(r=>r.price.id==="c")).toMatchObject({date:gone.date,removed:4,current:false});
  expect(rows.find(r=>r.revision===1)).toMatchObject({date:jan.date,current:false});
});

it("dates only by effective or marked upload date in Vietnam, never by revision time",()=>{
  const noDate=price({date:""}),fallback=price({id:"b",versionId:"v",date:""});
  const rows=observations([noDate,fallback], [event(1,noDate)], [
    {versionId:"v",uploadedAt:"2026-01-31T18:00:00Z",fileId:"file",fileName:"a",version:1,folderId:"x"},
  ]);
  expect(rows.find(r=>r.price.id==="b")).toMatchObject({date:"2026-02-01",upload:true});
  expect(rows.find(r=>r.price.id==="a")).toMatchObject({date:"",upload:false});
});

function costs():EstimateData{
  return {
    groups:[{id:"g",name:"G",overhead:10,other:0,vat:10,profit:0,temporary:0,versionId:null,reference:null}],
    prices:[price(),price({id:"b",supplier:"B",price:80,freight:0})],
    works:["x","y"].map(id=>({id,name:id,code:"CT",group:"g",unit:"m²",quantity:2,row:0,extra:zero(),
      parts:[{input:"a",usage:2,factor:1.5},{input:"a",usage:1,factor:1}]})),
  };
}
it("previews only selected works including repeated parts and indirect costs, leaving source and price data intact",()=>{
  const book=costs(),before=calculateEstimate(book);
  const result=previewSource(book,"a","b",new Set(["y"]))!;
  expect(result.works[0]).toBe(book.works[0]);
  expect(result.works[1]?.parts).toEqual(book.works[1]?.parts.map(p=>({...p,input:"b"})));
  expect(result.report.total).toBe(Math.round((120+80)*8*1.21));
  expect(calculateEstimate(book).total).toEqual(before.total);
  expect(previewSource(book,"a","b",new Set())).toBeNull();
  expect(previewSource(book,"a","b",new Set(["missing"]))).toBeNull();
  for(const patch of [{price:null},{kind:"equipment" as const},{unit:"m"}]){
    book.prices[1]=price({id:"b",...patch});
    expect(previewSource(book,"a","b",new Set(["x"]))).toBeNull();
  }
});

it("computes prior-month changes by source using the last unambiguous delivered price, across year boundaries",()=>{
  const rows=observations([
    price({id:"c",supplier:"B",price:50,date:"2025-12-30"}),
    price({id:"d",supplier:"A",price:75,date:"2025-12-15"}),
    price({id:"e",supplier:"A",price:130,date:"2025-12-30"}),
    price({id:"f",supplier:"A",price:300,date:"2026-03-01"}),
    price(),
  ],[],[]);
  const changes=monthlyChanges(rows);
  expect(changes.get(rows.find(r=>r.price.id==="a")!)).toEqual({delta:-30,percent:-20});
  expect(changes.get(rows.find(r=>r.price.id==="f")!)?.delta).toBeNull();
  const tied=observations([price(),price({id:"b",date:"2025-12-21"}),price({id:"c",price:130,date:"2025-12-21"})],[],[]);
  expect(monthlyChanges(tied).get(tied[0]!)?.delta).toBeNull();
});
