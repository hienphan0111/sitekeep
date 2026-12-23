import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it} from "vitest";
import type {ProjectDto,SiteEntry,SiteInspection,SitePlan,SiteView} from "@sitekeep/shared";
import {ProjectContext} from "../../src/app/context/project";
import {Inspections} from "../../src/features/site-quality/Inspections";

const common={title:"Đá",date:"2026-03-01",note:"",author:"A",authorId:"a",updatedAt:"2026-03-01T10:00:00Z",history:[]};
const plan:SitePlan={...common,kind:"itp",id:"p",code:"ITP-01",point:"hold",status:"approved",criteria:["Grade"],activity:"Steel",standard:"Standard"};
const ir:SiteInspection={...common,kind:"ir",id:"i",code:"IR-01",location:"Tầng 2",planId:"p",status:"draft",
  checks:[{label:"Grade",result:"pass",note:""}],evidence:{link:null,photos:[]}};
function list(mode:"itp"|"ir"|"mir",entries:SiteEntry[],rights:"viewer"|"editor"|"admin",selected=""){
  const view:SiteView={userId:"u",members:[],costAccess:false,admin:rights==="admin",editor:rights==="editor",revision:1,editors:[],entries};
  const tools={id:"project",selected,view,send:async()=>{},issue:String,status:String,open:()=>{}};
  const page=createElement(Inspections,{tools,mode});
  return renderToStaticMarkup(createElement(ProjectContext.Provider,{value:{id:"project",code:"T",name:"Test"} as ProjectDto},page));
}

it("requires an approved plan for inspection creation and hides changes from viewers",()=>{
  for(const mode of ["ir","mir"] as const){
    expect(list(mode,[{...plan,status:"submitted"}],"editor")).toMatch(/<button(?=[^>]*qi-new)(?=[^>]*disabled)/);
    expect(list(mode,[plan],"admin")).not.toMatch(/<button(?=[^>]*qi-new)(?=[^>]*disabled)/);
  }
  const page=list("ir",[plan,ir],"viewer");
  expect(page).toContain("IR-01");
  expect(page).toContain("ITP-01");
  expect(page).toContain("qi-print");
  expect(page).not.toMatch(/qi-(new|submit|edit|approve|return)"/);
});

it("allows editors to amend returned inspections and reserves reviewer decisions for admins",()=>{
  const back=list("ir",[plan,{...ir,status:"returned"}],"editor");
  expect(back).toContain("qi-edit");
  expect(back).toContain("qi-submit");
  const pending:SiteEntry[]=[plan,{...ir,status:"submitted"}];
  expect(list("ir",pending,"editor")).not.toMatch(/qi-(approve|return|edit|submit)"/);
  const reviewer=list("ir",pending,"admin");
  expect(reviewer).toContain("qi-approve");
  expect(reviewer).toContain("qi-return");
  expect(list("itp",[plan],"admin")).not.toMatch(/qi-(edit|approve|submit|return)"/);
});

it("shows failures and disables approval, keeping return available",()=>{
  const failed=list("ir",[plan,{...ir,status:"submitted",checks:[{label:"Grade",result:"fail",note:"Wrong grade"}]}],"admin");
  expect(failed).toMatch(/<button(?=[^>]*qi-approve)(?=[^>]*disabled)/);
  expect(failed).toContain("qi-return");
  expect(failed).toContain("failed");
});

it("puts the inspection opened from an NCR first, even on a later page",()=>{
  const rows=Array.from({length:36},(_,i)=>({...ir,id:"id"+i,code:"REF"+i}));
  const page=list("ir",[plan,...rows],"viewer","id35");
  expect(page.indexOf("REF35")).toBeGreaterThan(0);
  expect(page.indexOf("REF35")).toBeLessThan(page.indexOf("REF0"));
});

it("shows suspended acceptance after an NCR opens against a previously approved record",()=>{
  const ncr:SiteEntry={...common,kind:"ncr",code:"NC-01",id:"n",status:"open",inspectionId:"i",
    priority:"normal",due:"2026-04-02",assigneeId:"u",location:"Tầng 2",evidence:{link:null,photos:[]}};
  const page=list("ir",[plan,{...ir,status:"approved"},ncr],"viewer");
  expect(page).toContain("qi-suspended");
  expect(page).not.toContain("qi-approve");
  expect(list("ir",[plan,{...ir,status:"approved"},{...ncr,status:"closed"}],"viewer")).not.toContain("qi-suspended");
});

it("stops incomplete inspection drafts before submission but permits reporting failed checks",()=>{
  for(const result of ["pending","na","pass","fail"] as const){
    const page=list("ir",[plan,{...ir,checks:[{label:"Grade",result,note:"Reason"}]}],"editor");
    expect(/<button(?=[^>]*qi-submit)(?=[^>]*disabled)/.test(page)).toBe(result==="na"||result==="pending");
  }
});
