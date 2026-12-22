import {describe,expect,it} from "vitest";
import type {CostRecord} from "../src/coordination/estimates.js";
import {remainingFieldQuantity,fieldView,previewField,changeField,certifiedContent,type ExecutionView,type FieldCommand,type FieldPayload} from "../src/coordination/execution.js";
import {ledgerTotals} from "../src/coordination/costing.js";

const now="2026-02-12T10:00:00Z";
const scope={id:"g",name:"Work",vat:10,overhead:0,other:0,profit:0,temporary:0};
const line={id:"a",group:"g",code:"A",name:"Pipe",unit:"m",quantity:10,rate:100};
const contract:CostRecord={id:"contract",title:"Frozen",bookRevision:1,stage:"contract",revision:2,number:1,parentId:null,
  updatedAt:now,updatedBy:"P",finalizedAt:now,finalizedBy:"P",total:1000,
  content:{lines:[line],scopes:[scope],adjustment:-100,note:"Discount",party:"A",date:"2026-01-01"}};
const blank=()=>fieldView(contract,0,{entries:[],budgets:[]},true);
const info={title:"Test",note:"Test",date:"2026-01-31"};
const cert:FieldPayload={...info,kind:"certificate",start:"2026-01-01",end:"2026-01-31",code:"Q1",quantities:[{id:"a",quantity:4}]};
const payment:FieldPayload={...info,kind:"payment",certificateId:"Q1",amount:250,code:"P1"};
const variation:FieldPayload={...info,kind:"variation",code:"V1",changes:[{id:"a",quantity:-1}],
  additions:[{...line,id:"b",code:"B",quantity:2,rate:150}]};
function run(v:ExecutionView,cmd:FieldCommand,id="next"){
  return changeField(v,cmd,{id,by:"A",at:now});
}
function apply(v:ExecutionView,cmd:FieldCommand,id?:string){
  const outcome=run(v,cmd,id);
  if("error" in outcome)throw Error(outcome.error);
  return outcome;
}
function post(v:ExecutionView,payload:FieldPayload){
  return apply(apply(v,{action:"save",payload},payload.code),{action:"approve",id:payload.code});
}
describe("field cost controls",()=>{
  it("locks approved quantities and distributes a fixed contract discount only once",()=>{
    const draft=apply(blank(),{action:"save",payload:cert},"Q1");
    expect(draft.certified).toBe(0);
    expect(draft.lines[0].accepted).toBe(0);
    const v=apply(draft,{action:"approve",id:"Q1"});
    expect(v.certified).toBe(400);
    expect(v.lines[0].accepted).toBe(4);
    expect(run(v,{action:"approve",id:"Q1"})).toEqual({error:"closed"});
    expect(previewField(v,{...cert,code:"Q2"})).toEqual({error:"period"});
    const revised=post(v,variation);
    expect(revised).toMatchObject({revised:1220,certified:400,lines:[{quantity:9,accepted:4},{quantity:2,original:0}]});
    expect(revised.entries[1].value).toBe(220);
    expect(certifiedContent(revised)!.adjustment).toBe(-40);
    const complete=post(revised,{...cert,code:"Q2",date:"2026-02-28",start:"2026-02-01",end:"2026-02-28",
      quantities:[{id:"a",quantity:5},{id:"b",quantity:2}]});
    expect(complete.entries.at(-1)!.value).toBe(820);
    expect(complete.certified).toBe(1220);
    expect(ledgerTotals(certifiedContent(complete)!)?.total).toBe(1220);
    expect(contract.content.lines).toEqual([line]);
    expect(contract.content.lines[0].quantity).toBe(10);
  });
  it("binds every payment to its own approved certificate and rechecks competing drafts",()=>{
    expect(previewField(blank(),payment)).toEqual({error:"certificate"});
    const v=post(blank(),cert);
    const draft=apply(v,{action:"save",payload:payment},"P1");
    const paid=post(draft,{...payment,code:"P2",amount:300});
    expect(paid.paid).toBe(300);
    expect(run(paid,{action:"approve",id:"P1"})).toEqual({error:"overpay"});
    const changed=apply(paid,{action:"save",id:"P1",payload:{...payment,amount:100}});
    expect(apply(changed,{action:"approve",id:"P1"}).paid).toBe(400);
    expect(previewField(paid,{...payment,code:"P3",date:"2026-01-30"})).toEqual({error:"date"});
  });
  it("preserves rejected records, prevents duplicate codes and enforces administrator decisions",()=>{
    const draft=apply({...blank(),admin:false},{action:"save",payload:cert},"Q1");
    expect(run(draft,{action:"approve",id:"Q1"})).toEqual({error:"permission"});
    expect(run(draft,{action:"budget",amount:0,note:"A"})).toEqual({error:"permission"});
    const rejected=apply({...draft,admin:true},{action:"reject",id:"Q1",reason:"Scope"});
    expect(rejected.entries[0]).toMatchObject({status:"rejected",reason:"Scope"});
    expect(rejected.certified).toBe(0);
    expect(previewField(rejected,{...cert,code:" q1 "})).toEqual({error:"duplicate"});
    expect(run(rejected,{action:"save",payload:cert,id:"Q1"})).toEqual({error:"closed"});
    const b=apply(rejected,{action:"budget",amount:0,note:"Zero"});
    expect(b.budget).toBe(0);
    expect(apply(b,{action:"budget",amount:null,note:"Clear"}).budgets).toHaveLength(2);
  });
  it("rejects excess quantities, repeated rows, invalid date and reductions that invalidate approved work",()=>{
    expect(previewField(blank(),{...cert,quantities:[{id:"a",quantity:11}]})).toEqual({error:"quantity"});
    expect(previewField(blank(),{...cert,quantities:[...cert.quantities,...cert.quantities]})).toEqual({error:"duplicate"});
    expect(previewField(blank(),{...cert,date:"2026-02-31"})).toEqual({error:"date"});
    const v=post(blank(),cert);
    expect(previewField(v,{...variation,changes:[{id:"a",quantity:-7}]})).toEqual({error:"quantity"});
    expect(previewField(v,{...variation,additions:[line]})).toEqual({error:"duplicate"});
    expect(previewField(v,{...variation,date:"2026-01-03"})).toEqual({error:"date"});
    expect(previewField(v,{...variation,changes:[{id:"a",quantity:-6}],additions:[]})).toEqual({error:"negative"});
  });
});

describe("field quantities and currency precision",()=>{
  function start(quantity:number,rate:number,adjustment:number){
    const content={...contract.content,lines:[{...line,quantity,rate}],scopes:[{...scope,vat:0}],adjustment};
    const total=ledgerTotals(content)!.total;
    return fieldView({...contract,total,content},0,{entries:[],budgets:[]},true);
  }
  const first=(quantity:number)=>({...cert,quantities:[{id:"a",quantity}]});
  const last=(quantity:number)=>({...first(quantity),code:"Q2",start:"2026-02-01",end:"2026-02-28",date:"2026-02-28"});
  it("apportions a positive adjustment before rounding a sub-dong contract basis",()=>{
    const partial=post(start(100,0.004,100000),first(1));
    expect(partial.certified).toBe(1000);
    const revised=post(partial,{...variation,changes:[{id:"a",quantity:10}],additions:[]});
    expect(revised.revised).toBe(100000);
    expect(post(revised,last(109)).certified).toBe(100000);
  });
  it("holds a fixed payment without a priced basis until all quantities are accepted",()=>{
    const partial=post(start(10,0,1200),first(2));
    expect(partial.certified).toBe(0);
    expect(post(partial,last(8)).certified).toBe(1200);
  });
  it("preserves fine source quantities across variations and certifies only an exact fine residual",()=>{
    const original=start(0.333333333,1e9,0);
    const adjusted=post(original,{...variation,changes:[{id:"a",quantity:0.1}],additions:[]});
    expect(adjusted.lines[0].quantity).toBe(0.433333333);
    expect(adjusted.revised).toBe(433333333);
    const partial=post(adjusted,first(0.4));
    const remainder=remainingFieldQuantity(partial.lines[0]);
    expect(remainder).toBe(0.033333333);
    expect(previewField(partial,last(0.033333332))).toEqual({error:"quantity"});
    expect(previewField(partial,last(0.033334))).toEqual({error:"quantity"});
    const full=post(partial,last(remainder));
    expect(full.certified).toBe(433333333);
    expect(full.lines[0].accepted).toBe(full.lines[0].quantity);
    expect(remainingFieldQuantity(full.lines[0])).toBe(0);
  });
  it("retains scientific notation sources and handles decimal additions without residue",()=>{
    const v=post(start(1e-8,1e10,0),first(1e-8));
    expect(v.certified).toBe(100);
    const b=post(start(0.3,1e9,0),first(0.1));
    expect(remainingFieldQuantity(b.lines[0])).toBe(0.2);
    expect(post(b,last(0.2)).lines[0].accepted).toBe(0.3);
  });
});
