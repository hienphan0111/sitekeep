import {describe,expect,it} from "vitest";
import type {CostRecord} from "../src/coordination/estimates.js";
import {fieldView,previewField,changeField,type ExecutionView,type FieldCommand,type FieldPayload} from "../src/coordination/execution.js";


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
import {fieldFinance,financeBalances,previewFinance,type FinancePayload} from "../src/coordination/finance.js";
const advance={...info,code:"A1",kind:"advance",amount:200} as const;
const request={...info,code:"R1",kind:"request",certificateId:"Q1",contractNo:"HD",owner:"Client",packageName:"P",invoice:"",attachments:"",
  recovery:60,retention:20,deduction:10,tax:5,vat:36} as const;
const release={...info,code:"H1",kind:"release",amount:10,requestId:"R1"} as const;
function book(v:ExecutionView,payload:FinancePayload){
  return apply(apply(v,{action:"financeSave",payload},payload.code),{action:"financeApprove",id:payload.code});
}
const accepted=()=>post(book(blank(),advance),cert);
describe("construction settlement",()=>{
  it("keeps old books and frozen requests consistent through prior and later partial payments, budget, releases and refunds",()=>{
    expect(fieldFinance(post(blank(),cert))).toMatchObject({due:400,cashPaid:0});
    const v=book(post(accepted(),payment),request);
    expect(fieldFinance(v)).toMatchObject({due:55,cashPaid:450,retained:20,outstandingAdvance:140});
    const snapshot=v.finance?.at(-1)?.snapshot;
    expect(snapshot).toMatchObject({previousPaid:250,certified:400,revision:v.revision,paid:250});
    expect(v.finance?.at(-1)?.value).toBe(55);
    const paid=apply(post(v,{...payment,code:"P2",amount:55}),{action:"budget",amount:1500,note:"a"});
    const end=book(book(paid,release),{...advance,kind:"refund",code:"A2",amount:140});
    expect(fieldFinance(end)).toEqual({due:0,cashPaid:375,retained:10,retention:20,released:10,
      outstandingAdvance:0,advances:200,refunds:140,recovered:60,deductions:10,tax:5});
    expect(financeBalances(end)[0]).toMatchObject({due:0,paid:305,retained:10,released:10,request:{snapshot}});
    expect(previewFinance(end,{...release,code:"H2",amount:11})).toEqual({error:"retentionLimit"});
    expect(previewField(end,{...payment,code:"P3",amount:1})).toEqual({error:"overpay"});
    expect(previewFinance(end,{...advance,kind:"refund",amount:1})).toEqual({error:"advanceLimit"});
  });
  it("revalidates competing drafts, permissions, decisions and limits",()=>{
    const v=apply(accepted(),{action:"financeSave",payload:request},"draft");
    const cmd={action:"financeApprove",id:"draft"} as const;
    expect(run({...v,admin:false},cmd)).toEqual({error:"permission"});
    expect(fieldFinance(v).due).toBe(400);
    const b=book(v,{...request,code:"R2"});
    expect(run(b,cmd)).toEqual({error:"hasRequest"});
    expect(run(b,{action:"financeReject",id:"draft",reason:" "})).toHaveProperty("error");
    const x=apply(b,{action:"financeReject",id:"draft",reason:"duplicate"});
    expect(run(x,cmd)).toEqual({error:"closed"});
    expect(fieldFinance(x)).toEqual(fieldFinance(b));
    expect(run(x,{action:"financeSave",payload:{...request,code:" r1 "}})).toEqual({error:"duplicate"});
    expect(previewFinance(v,{...advance,code:"X",amount:801})).toEqual({error:"advanceLimit"});
    expect(previewField(book(accepted(),{...advance,code:"A2",amount:700}),payment)).toEqual({error:"advanceLimit"});
    expect(previewField(book(blank(),{...advance,amount:1000}),{...variation,additions:[]})).toHaveProperty("error");
  });
  it("rejects invalid settlements and allows a fully offset request",()=>{
    const v=accepted();
    for(const diff of [{recovery:201},{retention:326},{deduction:0.5},{tax:-1},{vat:401},{variationValue:401},{owner:" "},{note:""},{date:"2026-02-30"},{date:"2026-01-30"}]){
      expect(previewFinance(v,{...request,...diff})).toHaveProperty("error");
    }
    const b=book(v,{...request,retention:325,vat:null,date:"2026-02-02"});
    expect(fieldFinance(b).due).toBe(0);
    expect(previewField(b,payment)).toHaveProperty("error");
    expect(previewFinance(b,release)).toHaveProperty("error");
    expect(previewFinance(v,release)).toHaveProperty("error");
  });
  it("cannot backdate a payment into a month before the refund freed up the limit",()=>{
    const first=post(book(blank(),{...advance,amount:1000}),cert);
    const v=book(first,{...advance,kind:"refund",amount:1000,date:"2026-02-01",code:"F"});
    expect(previewField(v,payment)).toEqual({error:"financeDate"});
    expect(previewField(v,variation)).toEqual({error:"financeDate"});
    expect(previewField(v,{...payment,date:"2026-02-01"})).toHaveProperty("value",250);
  });
});
