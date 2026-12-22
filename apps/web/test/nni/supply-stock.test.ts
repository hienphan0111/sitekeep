import {expect,it} from "vitest";
import type {ElementRef} from "../../src/features/timeline/timeline";
import type {SupplyTotals} from "@sitekeep/shared";
import {destinations,eligibleOrders,warehouseChoices,warehouseNames,stockElements,stockPayload,stockQuantity,stockViewer,stockSearch,type Movement} from "../../src/features/estimate/supply-stock";

const base={date:"2026-04-01",note:" received ",code:" PN-01 ",warehouse:" Kho A ",orderId:"order",quantity:"0,5",
  storey:" Tầng 1 ",zone:"Trục 2",versionId:"v",guid:"Aa$"};
it("parses quantities with Vietnamese decimals, refuses grouping and allows zero only on a count",()=>{
  for(const text of ["-1","1e5","1.000,1","0.0000001","1000000000001","999999999999.000001","","  ","2,"]){
    expect(stockQuantity(text,"count")).toBeNull();
  }
  expect(stockQuantity("0","issue")).toBeNull();
  expect(stockQuantity("0.000","receipt")).toBeNull();
  expect(stockQuantity(" 0,000001 ","issue")).toBe(0.000001);
  expect(stockQuantity("0","count")).toBe(0);
});

it("never includes destination or IFC fields for receipts or counts",()=>{
  const common={date:base.date,note:"received",code:"PN-01",warehouse:"Kho A",orderId:"order",quantity:0.5};
  expect(stockPayload("receipt",base)).toEqual({...common,kind:"receipt"});
  expect(stockPayload("count",{...base,quantity:"0"})).toEqual({...common,kind:"count",quantity:0});
  expect(stockPayload("issue",base)).toEqual({...common,kind:"issue",zone:base.zone,storey:"Tầng 1",link:{versionId:"v",guid:"Aa$"}});
  expect(stockPayload("issue",{...base,guid:""})).toBeNull();
  expect(stockPayload("issue",{...base,versionId:""})).toBeNull();
  expect(stockPayload("issue",{...base,guid:"",versionId:""})).toMatchObject({link:null});
  expect(stockPayload("issue",{...base,zone:"  "})).toBeNull();
});

it("limits large IFC selects while pinning a draft's exact GUID and exposing matches outside the first page",()=>{
  const rows:ElementRef[]=Array.from({length:400},(_,i)=>({guid:"a"+i,ifcClass:"IfcWall",name:null,storey:null}));
  rows.push({guid:"t$B",ifcClass:"IfcSlab",name:"Sàn Đông",storey:"Tầng 42"});
  const initial=stockElements(rows,"","t$B");
  expect(initial.options.length).toBeLessThan(110);
  expect(initial.limited).toBe(true);
  expect(initial.options).toContain(rows.at(-1));
  expect(stockElements(rows,"san dong","").options).toEqual([rows.at(-1)]);
  expect(stockElements(rows,"tang 42","").options).toEqual([rows.at(-1)]);
  expect(stockElements(rows,"t$B","t$B").options).toEqual([rows.at(-1)]);
  expect(stockElements(rows,"missing","gone").options).toEqual([]);
  expect(stockSearch("  Khu   ĐÔNG ")).toBe("khu dong");
  const url=new URL(stockViewer("p",{guid:"t$B",versionId:"v2"}),"http://127.0.0.1");
  expect(url.pathname).toBe("/projects/p/viewer");
  expect(url.searchParams.get("select")).toBe("t$B");
  expect(url.searchParams.get("v")).toBe("v2");
});

const entry={id:"one",kind:"issue",warehouse:"Kho A",quantity:0.1,status:"approved",
  storey:"Tầng 1",zone:"Phía Nam",orderId:"one",link:{versionId:"v",guid:"t$B"}} as const;

it("groups approved issues by PO, warehouse, storey, zone and exact version + GUID",()=>{
  const rows=destinations([entry,{...entry,quantity:0.2,zone:"phía  nam"},
    {...entry,status:"draft"},{...entry,status:"rejected"},{...entry,kind:"receipt"},
    {...entry,id:"b",link:{versionId:"v",guid:"t$b"}},{...entry,id:"c",link:{versionId:"other",guid:"t$B"}},
    {...entry,id:"d",warehouse:"Kho B"},{...entry,id:"e",storey:"Tầng 2"},
    {...entry,id:"f",orderId:"another"},{...entry,id:"g",zone:"Phía Bắc"},
  ] as unknown as Movement[]);
  expect(rows).toHaveLength(7);
  expect(rows[0]).toMatchObject({quantity:0.3,count:2});
});

it("excludes exhausted POs from receipts, allows empty bins for counts, retains old draft choices",()=>{
  const order={id:"one"},other={id:"two"};
  const totals={orders:[{order,remaining:0},{order:other,remaining:2}],
    stocks:[{order,warehouse:"Kho A",stock:1},{order,warehouse:"Kho B",stock:0}]
  } as unknown as SupplyTotals;
  expect(eligibleOrders(totals,"receipt").map(r=>r.order.id)).toEqual(["two"]);
  expect(eligibleOrders(totals,"receipt","one")).toHaveLength(2);
  expect(eligibleOrders(totals,"issue").map(r=>r.order.id)).toEqual(["one"]);
  expect(warehouseChoices(totals,"issue","one")).toEqual(["Kho A"]);
  expect(warehouseChoices(totals,"count","one")).toEqual(["Kho A","Kho B"]);
  expect(warehouseChoices(totals,"issue","one","Kho B")).toEqual(["Kho A","Kho B"]);
});
it("keeps the first approved spelling and folds warehouse case and spacing only",()=>{
  expect(warehouseNames(["Kho A","KHO   a","Kho B","Kho Bình","kho binh"])).toEqual(["Kho A","Kho B","Kho Bình","kho binh"]);
});
it("distinguishes IFC GUIDs differing only in case when pasted in full",()=>{
  const e={name:null,ifcClass:"IfcWall",storey:null,guid:"1"+("B".repeat(21))};
  const lower={...e,guid:e.guid.toLowerCase()};
  expect(stockElements([e,lower],lower.guid,"").options).toEqual([lower]);
});
