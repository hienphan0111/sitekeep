import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import {fieldView,financeBalances,type SiteRef,type FinanceEntry} from "@sitekeep/shared";
import {FinanceEditor,FinanceReview} from "../../src/features/estimate/finance-register-dialogs";
import {FieldForm} from "../../src/features/estimate/field-cert-form";
import type {Certificate} from "../../src/features/estimate/field-cert";
import {FieldReport} from "../../src/features/estimate/FieldReport";
import {InspectionPicker,InspectionLinks,siteHeld} from "../../src/features/estimate/field-inspections";
import type {InspectionSource,FieldTools} from "../../src/features/estimate/field-tools";

vi.mock("../../src/features/nni/ReportActions",()=>({Report:({sections}:{sections:()=>unknown})=>JSON.stringify(sections())}));
let save:()=>Promise<void>;
vi.mock("../../src/features/estimate/Controls",async importOriginal=>({
  ...await importOriginal<typeof import("../../src/features/estimate/Controls")>(),
  Editor:({children,onSave,disabled}:{children:React.ReactNode;onSave:()=>Promise<void>;disabled:boolean})=>{
    save=onSave;
    return createElement("fieldset",{disabled},children);
  }
}));

const approved:SiteRef={id:"accepted",kind:"ir",code:"IR-1",title:"Foundations",date:"2026-04-01",accepted:true};
const blocked:SiteRef={...approved,id:"blocked",kind:"mir",code:"MIR-1",title:"Steel",accepted:false};
const site:InspectionSource={projectId:"demo",refs:[approved,blocked],failed:false,refresh:vi.fn()};
function picker(ids:string[],source=site){
  return renderToStaticMarkup(createElement(InspectionPicker,{site:source,ids,change:vi.fn()}));
}

it("shows approved IR/MIR, disables held choices and retains checked items on edit",()=>{
  const page=picker([approved.id]);
  expect(page).toContain("IR-1");
  expect(page).toContain("MIR-1");
  expect(page.match(/<input[^>]+value="accepted"[^>]*>/)?.[0]).toContain("checked");
  expect(page.match(/<input[^>]+value="blocked"[^>]*>/)?.[0]).toContain("disabled");
  expect(page).not.toContain("field-inspection-hold");
  expect(picker([blocked.id])).toContain("field-inspection-hold");
  expect(siteHeld(site,[approved.id])).toBe(false);
  expect(siteHeld(site,[blocked.id,approved.id])).toBe(true);
});

it("links to both project inspections without disclosing restricted record IDs",()=>{
  const ids=[approved.id,blocked.id,"secret-uuid"];
  const details=renderToStaticMarkup(createElement(InspectionLinks,{site,ids}));
  expect(details).toContain("/projects/demo/qa-qc?panel=ir&amp;record=accepted");
  expect(details).toContain("/projects/demo/qa-qc?panel=mir&amp;record=blocked");
  expect(details).toContain("field-inspection-hold");
  expect(details).not.toContain("secret-uuid");
  const restricted=picker(ids,{...site,refs:[]});
  expect(restricted).not.toContain("secret-uuid");
  expect(restricted).not.toContain("IR-1");
  expect(restricted).toContain("field-inspection-missing");
  expect(picker(ids,{...site,refs:null,failed:true})).toContain("field-inspection-retry");
  expect(picker(ids,{...site,refs:null})).toContain('role="status"');
});

const at="2026-04-02T09:00:00Z";
const certificate:Certificate={
  id:"c",kind:"certificate",code:"Q1",title:"April",date:"2026-04-02",start:"2026-04-01",end:"2026-04-02",
  quantities:[{id:"a",quantity:1}],inspectionIds:[approved.id],note:"",author:"Inspector",status:"draft",
  value:null,updatedAt:at,decidedAt:null,decidedBy:null,reason:""
};
function snapshot(entry:Certificate){
  return fieldView({
    id:"contract",number:1,title:"Package",total:1000,bookRevision:1,revision:1,stage:"contract",parentId:null,
    updatedAt:at,updatedBy:"A",finalizedAt:at,finalizedBy:"A",
    content:{lines:[{id:"a",group:"g",name:"Pipe",code:"A",quantity:10,unit:"m",rate:100}],
      scopes:[{id:"g",name:"Work",vat:0,overhead:0,other:0,profit:0,temporary:0}],
      adjustment:0,date:"2026-04-01",note:"",party:"Builder"}
  },1,{entries:[entry],budgets:[]},true);
}
it("preserves links when saving edited quantities and locks inaccessible or held certificates",async()=>{
  const send=vi.fn();
  const render=(source:InspectionSource,entry=certificate)=>renderToStaticMarkup(createElement(FieldForm,{
    entry,payments:false,close:vi.fn(),tools:{site:source,view:snapshot(entry),issue:k=>k,send}
  }));
  expect(render(site)).not.toMatch(/^<fieldset disabled/);
  await save();
  expect(send).toHaveBeenCalledWith(expect.objectContaining({id:"c",payload:expect.objectContaining({inspectionIds:[approved.id]})}));
  expect(render(site,{...certificate,inspectionIds:[blocked.id]})).toMatch(/^<fieldset disabled/);
  expect(render({...site,refs:[]})).toMatch(/^<fieldset disabled/);
  expect(render({...site,refs:[]},{...certificate,inspectionIds:undefined})).not.toMatch(/^<fieldset disabled/);
});

it("applies an inspection hold to payments, requests and retention releases only for that certificate",()=>{
  const base={...certificate,note:"Retention",snapshot:null};
  const request:FinanceEntry={...base,kind:"request",certificateId:"c",code:"REQ",id:"r",owner:"Owner",
    packageName:"Pack",contractNo:"1",invoice:"",attachments:"",retention:5,tax:0,vat:null,recovery:0,deduction:0};
  const release:FinanceEntry={...base,kind:"release",code:"RET",id:"rel",requestId:"r",amount:5};
  const payment={...base,kind:"payment" as const,code:"PAY",id:"p",certificateId:"c",amount:10};
  for(const record of [blocked,approved]){
    const view=snapshot({...certificate,status:"approved",value:100,inspectionIds:[record.id]});
    const tools:FieldTools={view,issue:k=>k,send:vi.fn(),site};
    const assertLock=(html:string)=>{
      expect(html.includes("field-inspection-hold")).toBe(!record.accepted);
      expect(html.startsWith("<fieldset disabled")).toBe(!record.accepted);
    };
    assertLock(renderToStaticMarkup(createElement(FieldForm,{entry:payment,tools,payments:true,close:vi.fn()})));
    for(const entry of [request,release]){
      if(entry.kind==="release")view.finance=[{...request,status:"approved",value:95}];
      const props={tools,entry,balances:financeBalances(view),close:vi.fn()};
      assertLock(renderToStaticMarkup(createElement(FinanceEditor,{...props,kind:entry.kind,outstanding:0})));
      const review=renderToStaticMarkup(createElement(FinanceReview,{...props,mode:"approve"}));
      expect(review.includes("field-inspection-hold")).toBe(!record.accepted);
      expect(review.match(/<input[^>]*data-testid="fin-confirm"[^>]*>/)?.[0]?.includes("disabled")).toBe(!record.accepted);
    }
  }
});

it("exports certificate QA codes and statuses, excluding unrelated inspections and internal IDs",()=>{
  const view=snapshot({...certificate,status:"approved",value:100,inspectionIds:[blocked.id,"private-id"]});
  const page=renderToStaticMarkup(createElement(FieldReport,{view,site}));
  expect(page).toContain("MIR-1");
  expect(page).toContain("Steel");
  expect(page).not.toContain("Foundations");
  expect(page).not.toContain("private-id");
});
