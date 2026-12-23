import {createElement,type ReactNode} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import type {SiteInspection,SitePlan,SiteView} from "@sitekeep/shared";
import {InspectionEditor} from "../../src/features/site-quality/inspection-editor";
import {InspectionReview} from "../../src/features/site-quality/inspection-record";

// Render the dialog bodies without a browser portal. Keep the real Grid and evidence controls.
vi.mock("../../src/features/estimate/Controls",async original=>{
  const controls=await original<typeof import("../../src/features/estimate/Controls")>();
  const shell=({children,disabled}:{children:ReactNode;disabled?:boolean})=>createElement("section",{"aria-disabled":disabled},children);
  return {...controls,Editor:shell,Modal:shell};
});

const common={title:"Thép",date:"2026-03-01",note:"",author:"A",authorId:"a",updatedAt:"2026-03-01T10:00:00Z",history:[]};
const plan:SitePlan={...common,kind:"itp",id:"p",code:"ITP-01",point:"hold",status:"approved",criteria:["Grade","Size"],activity:"Steel",standard:"Standard"};
const ir:SiteInspection={...common,kind:"ir",id:"i",code:"IR-01",location:"Zone 1",planId:"p",status:"submitted",
  checks:[{label:"Grade",result:"pass",note:"Rechecked"},{label:"Size",result:"na",note:"Outside scope"}],
  evidence:{link:null,photos:[]},history:[
    {at:common.updatedAt,userId:"u",by:"B",action:"submit",note:"",checks:[{label:"Grade",result:"fail",note:"Old issue"}],photos:[]},
    {at:common.updatedAt,userId:"u",by:"A",action:"return",note:"Review specification",photos:[]}
  ]};
const view:SiteView={userId:"u",members:[],costAccess:true,admin:true,editor:false,revision:1,editors:[],entries:[plan,ir]};
const tools={id:"prj",selected:"",view,send:async()=>{},issue:String,status:String,open:()=>{}};
const close=()=>{};

it("starts an ITP with a hold point and one required criterion",()=>{
  const html=renderToStaticMarkup(createElement(InspectionEditor,{mode:"itp",tools,plans:[],close}));
  expect(html).toMatch(/<option(?=[^>]*selected)(?=[^>]*value="hold")/);
  expect(html).toMatch(/<input(?=[^>]*qi-check-0)(?=[^>]*required)/);
  expect(html).not.toMatch(/qi-(plan|check-1|material)/);
  expect(html).toContain('aria-disabled="true"');
});
it("renders ordered ITP checks and the proper 5D and evidence controls",()=>{
  const mir=(costAccess:boolean)=>renderToStaticMarkup(createElement(InspectionEditor,{mode:"mir",tools:{...tools,view:{...view,costAccess}},plans:[plan],close}));
  const html=mir(true);
  for(const id of ["qi-plan","qi-batch","qi-material","qa-receipt","qa-version","qi-result-0","qi-observation-1"])expect(html).toContain(id);
  expect(html.indexOf("1. Grade")).toBeLessThan(html.indexOf("2. Size"));
  expect(mir(false)).not.toContain("qa-receipt");
  const work=renderToStaticMarkup(createElement(InspectionEditor,{mode:"ir",tools,plans:[plan],close}));
  expect(work).not.toMatch(/qa-receipt|qi-batch|qi-material/);
});
it("presents earlier results for review and requires confirmation or a reason",()=>{
  const review=(action:"details"|"return"|"approve")=>renderToStaticMarkup(createElement(InspectionReview,{action,entry:ir,tools,plan,close}));
  for(const text of ["Old issue","Review specification","Rechecked","Outside scope"])expect(review("details")).toContain(text);
  expect(review("approve")).toMatch(/<input(?=[^>]*qi-confirm)(?=[^>]*required)/);
  expect(review("return")).toMatch(/<textarea(?=[^>]*qi-reason)(?=[^>]*required)/);
  expect(review("return")).not.toContain("qi-confirm");
  expect(review("details")).not.toMatch(/qi-(confirm|reason)/);
});
