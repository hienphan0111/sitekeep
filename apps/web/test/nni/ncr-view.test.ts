import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import type {SiteNcr,SiteView,SiteInspection} from "@sitekeep/shared";
import {NonConformances} from "../../src/features/site-quality/NonConformances";
import type {SiteTools} from "../../src/features/site-quality/tools";

vi.mock("../../src/features/nni/ReportActions",()=>({Report:({rows,sections}:{rows:unknown;sections:()=>unknown})=>JSON.stringify([rows,sections()])}));
vi.mock("../../src/features/site-quality/ncr-dialogs",()=>({NcrEditor:()=>null,NcrReview:({mode,entry}:{mode:string;entry:SiteNcr})=>mode+"/"+entry.code}));
const record:SiteNcr={
  kind:"ncr",id:"one",code:"NCR-01",title:"Surface",date:"2026-04-01",location:"Level 4",note:"Fix",
  assigneeId:"a",due:"2026-04-05",authorId:"b",author:"Bao",updatedAt:"2026-04-01T01:00:00Z",
  status:"open",inspectionId:null,priority:"high",evidence:{link:null,photos:[]},
  history:[{at:"2026-04-03T01:00:00Z",action:"remedy",userId:"a",by:"An",note:"Repaired",photos:["restricted-photo-id"]}]
};
function render(status:SiteNcr["status"],overrides:Partial<SiteView>={},selected=""){
  const tools:SiteTools={id:"demo",selected,view:{entries:[{...record,status}],editors:[],revision:1,
    userId:"b",members:[{id:"a",name:"An Nguyen"}],costAccess:false,admin:false,editor:false,...overrides},
    send:vi.fn(),open:vi.fn(),issue:x=>x,status:x=>x};
  return renderToStaticMarkup(createElement(NonConformances,{tools}));
}
it("shows report history and assignee, without exposing private photo references in print",()=>{
  const page=render("remedied");
  for(const value of ["ncr-row","ncr-details","ncr-print","NCR-01","An Nguyen","Repaired"])expect(page).toContain(value);
  expect(page).not.toContain("restricted-photo-id");
  expect(page).not.toContain("ncr-new");
  expect(page).not.toContain("ncr-close");
});
it("shows lifecycle actions for editors, assigned members and verifiers",()=>{
  const draft=render("draft",{editor:true});
  for(const name of ["new","edit","submit"])expect(draft).toContain("ncr-"+name);
  expect(render("open")).not.toContain("ncr-remedy");
  expect(render("open",{userId:"a"})).not.toContain("ncr-remedy");
  expect(render("open",{userId:"a",editor:true})).toContain("ncr-remedy");
  const verify=render("remedied",{admin:true});
  expect(verify).toContain("ncr-close");
  expect(verify).toContain("ncr-reopen");
  expect(render("closed",{admin:true})).not.toContain("ncr-close");
});

it("opens a selected record, provides the source link and displays current and total counts",()=>{
  const ir:SiteInspection={...record,kind:"ir",id:"source",code:"IR-45",status:"approved",planId:"p",checks:[]};
  const page=render("draft",{entries:[ir,{...record,inspectionId:ir.id}]},"one");
  for(const token of ["ncr-selected","details/NCR-01","ncr-source","IR-45","1 / 1"])expect(page).toContain(token);
});
