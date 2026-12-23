// @vitest-environment happy-dom
import {afterEach,expect,it,vi} from "vitest";
import {act,createElement} from "react";
import {createRoot,type Root} from "react-dom/client";
import type {SiteInspection,SiteNcr} from "@sitekeep/shared";
import * as client from "../../src/shared/api/client";
import {TimelineQuality} from "../../src/features/timeline/TimelineQuality";

const ir:SiteInspection={kind:"ir",id:"i",code:"IR-08",date:"2026-03-01",location:"A",planId:"p",checks:[],
  title:"Walls",note:"",evidence:{link:{task:"AW",versionId:"v",guid:"G",revision:3},photos:[]},
  authorId:"u",author:"An",updatedAt:"2026-03-01T12:00:00Z",history:[],status:"approved"};
const ncr:SiteNcr={...ir,kind:"ncr",id:"n",code:"NCR-42",inspectionId:"i",due:"2026-03-02",status:"open",
  assigneeId:"a",priority:"high",evidence:{link:null,photos:[]}};
const task={code:"AW",name:"Bracing",guids:["G"],start:"2026-03-01",finish:"2026-03-10",
  actualStart:null,actualFinish:null,progress:0};
let root:Root;
async function render(){
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const el=document.createElement("div");
  root=createRoot(el);
  const draw=(revision:number)=>act(async()=>{
    root.render(createElement(TimelineQuality,{id:"demo",version:"v",plan:{revision,tasks:[task]}}));
  });
  await draw(3);
  return {el,draw};
}
afterEach(async()=>{
  await act(async()=>root?.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("silently omits the optional section when access is denied",async()=>{
  const get=vi.spyOn(client,"get").mockRejectedValue(new client.ApiError(403,"Forbidden"));
  const {el}=await render();
  expect(get).toHaveBeenCalledWith("/projects/demo/site-quality",expect.objectContaining({signal:expect.anything()}));
  expect(el.innerHTML).toBe("");
});
it("shows linked inspection holds, unresolved NCRs and the last saved revision without mutating progress",async()=>{
  vi.spyOn(client,"get").mockResolvedValue({entries:[ir,ncr]});
  const {el,draw}=await render();
  expect(el.querySelector('[data-testid="timeline-qa-task"]')?.textContent).toContain("Bracing");
  expect(el.querySelector('[data-testid="timeline-qa-held"]')).not.toBeNull();
  expect(el.querySelector('[data-testid="timeline-qa-stale"]')).toBeNull();
  expect(Array.from(el.querySelectorAll("a")).map(a=>a.getAttribute("href"))).toEqual([
    "/projects/demo/qa-qc?panel=dashboard&version=v","/projects/demo/qa-qc?panel=ir&record=i","/projects/demo/qa-qc?panel=ncr&record=n"
  ]);
  await draw(4);
  expect(el.querySelectorAll('[data-testid="timeline-qa-stale"]')).toHaveLength(2);
  expect(task.progress).toBe(0);
});
