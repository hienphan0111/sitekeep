import {expect,it} from "vitest";
import type {SupplyTotals} from "@sitekeep/shared";
import {supplyMetrics,parsePayment} from "../../src/features/estimate/supply-dashboard";

it("separates cash, unreceived orders and overdue deliveries by supplier without adding unlike units",()=>{
  const row=(name:string,delivery:string,value:number,paid:number,remaining:number)=>({
    order:{supplier:name,delivery,snapshot:{value}},paid,remaining,due:value-paid
  });
  const totals={committed:700,paid:330,budget:600,items:[{warnings:["overBudget","overNorm"]},{warnings:[]}],
    orders:[row(" Công ty A ","2026-01-01",100,50,0),row("công ty  A","2026-01-02",400,200,2),row("B","2026-01-03",200,80,1)]} as SupplyTotals;
  const m=supplyMetrics(totals,"2026-01-03");
  expect(m).toMatchObject({variance:100,due:370,alerts:1,late:1,open:2});
  expect(m.vendors).toEqual([
    {supplier:"Công ty A",count:2,committed:500,paid:250,due:250,open:1,late:1},
    {supplier:"B",count:1,committed:200,paid:80,due:120,open:1,late:0}
  ]);
  expect(supplyMetrics({...totals,budget:null},"2026-01-01").variance).toBeNull();
  expect(supplyMetrics({...totals,budget:0},"2026-01-01").variance).toBe(700);
});
it("accepts positive ungrouped whole VND only",()=>{
  expect(parsePayment(" 1050 ")).toBe(1050);
  for(const raw of ["","0","00","-20","1.0","1e2","1,000","9007199254740992"])expect(parsePayment(raw)).toBeNull();
});
