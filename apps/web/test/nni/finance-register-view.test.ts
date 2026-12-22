import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it} from "vitest";
import {fieldView,type CostRecord,type FinanceEntry} from "@sitekeep/shared";
import {FinanceRegister} from "../../src/features/estimate/FinanceRegister";

const now="2029-02-12T10:00:00Z";
const date="2029-01-31";
const contract:CostRecord={id:"contract",title:"Contract",bookRevision:1,stage:"contract",revision:1,number:1,parentId:null,
  updatedAt:now,updatedBy:"P",finalizedAt:now,finalizedBy:"P",total:1000,
  content:{lines:[],scopes:[],adjustment:0,note:"",party:"A",date:"2029-01-01"}};
const info={date,title:"Sample",note:"Supply",author:"A",updatedAt:now,reason:"",decidedAt:null,decidedBy:null};
const request:FinanceEntry={...info,id:"r",code:"DN-12",kind:"request",status:"draft",snapshot:null,value:null,
  certificateId:"c",owner:"Owner",contractNo:"AA",packageName:"Test",invoice:"",attachments:"",
  recovery:0,retention:41,deduction:0,tax:0,vat:null};

function register(admin:boolean,finance:FinanceEntry[]){
  const view=fieldView(contract,1,{entries:[{...info,id:"c",code:"NT-01",kind:"certificate",start:date,end:date,
    status:"approved",value:800,quantities:[]}],budgets:[],finance},admin);
  const tools={view,send:async()=>{},issue:String};
  return renderToStaticMarkup(createElement(FinanceRegister,{tools,dossier:()=>{}}));
}

it("shows the live request estimate in a draft without offering a dossier or decision to an editor",()=>{
  const html=register(false,[request]);
  expect(html).toContain("759");
  expect(html).toContain("fin-edit");
  expect(html).not.toMatch(/fin-(approve|reject|dossier)"/);
});

it("offers decisions to administrators and a dossier only after approval",()=>{
  const draft=register(true,[request]);
  expect(draft).toContain("fin-approve");
  expect(draft).toContain("fin-reject");
  const approved=register(true,[{...request,status:"approved",value:759}]);
  expect(approved).toContain("fin-dossier");
  expect(approved).not.toMatch(/fin-(approve|reject|edit)"/);
});
