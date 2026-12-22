import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it} from "vitest";
import type {ProjectDto,SupplyView,SupplyRequest,SupplyOrder,SupplyTotals} from "@sitekeep/shared";
import {ProjectContext} from "../../src/app/context/project";
import {SupplyOrders} from "../../src/features/estimate/SupplyOrders";

const input={name:"Steel",unit:"kg",code:"ST",id:"s"};
const base={status:"draft",date:"2026-03-01",author:"A",quantity:100,updatedAt:"2026-03-01T10:00:00Z",
  snapshot:{input,warnings:[],value:200,bookRevision:1}};
const request={...base,id:"r",code:"PR-01",kind:"request",needBy:"2026-04-01",source:null} as SupplyRequest;
const order={...base,kind:"order",id:"o",code:"PO-01",supplier:"Steel Shop",requestId:"r",price:2,freight:0,
  delivery:"2026-04-01",terms:"",note:""} as SupplyOrder;

function list(admin:boolean,doc:SupplyOrder|SupplyRequest,remaining=100){
  const view={admin,revision:1,bookRevision:1,book:{prices:[{...input,kind:"material"}]},entries:[doc]} as SupplyView;
  const totals={items:[{input,planned:100}],requests:[{request,ordered:100-remaining,remaining}],orders:[]} as SupplyTotals;
  const tools={id:"project",view,totals,send:async()=>{},issue:String,warning:String};
  const page=createElement(SupplyOrders,{tools,mode:doc.kind});
  return renderToStaticMarkup(createElement(ProjectContext.Provider,{value:{id:"project",code:"T",name:"Test"} as ProjectDto},page));
}

it("separates drafting from administrator decisions and only releases approved orders",()=>{
  const html=list(false,request);
  expect(html).toContain("PR-01");
  expect(html).toContain("so-edit");
  expect(html).not.toMatch(/so-(approve|reject|print)"/);
  const draft=list(true,order);
  expect(draft).toContain("so-approve");
  expect(draft).toContain("so-reject");
  expect(draft).not.toContain("so-print");
  const approved=list(true,{...order,status:"approved",decidedBy:"A",decidedAt:base.updatedAt});
  expect(approved).toContain("so-print");
  expect(approved).not.toMatch(/so-(edit|approve|reject)"/);
  expect(list(true,{...order,status:"rejected"})).not.toContain("so-print");
});
it("requires an open approved requisition to place more orders",()=>{
  expect(list(true,order,0)).toMatch(/<button(?=[^>]*supply-new-order)(?=[^>]*disabled)/);
  expect(list(true,order,10)).not.toMatch(/<button(?=[^>]*supply-new-order)(?=[^>]*disabled)/);
});
