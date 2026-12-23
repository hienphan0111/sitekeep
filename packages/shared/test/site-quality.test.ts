import {describe,expect,it} from "vitest";
import type {SiteCommand,SitePayload,SiteView} from "../src/coordination/site-quality.js";
import {changeSite,previewSite,activeNcr,siteAccepted,siteMetrics} from "../src/coordination/site-quality-engine.js";

const now="2026-04-02T08:00:00.000Z";
const members=[{id:"lead",name:"Lead"},{id:"author",name:"Inspector"},{id:"team",name:"Crew"}];
const blank=():SiteView=>({entries:[],editors:["author","team"],userId:"lead",revision:0,admin:true,editor:true,members,costAccess:true});
const as=(v:SiteView,userId:string):SiteView=>({...v,userId,admin:userId==="lead",editor:userId==="lead"||v.editors.includes(userId)});
const info={title:"Test",note:"Scope",date:"2026-04-02"};
const itp={...info,kind:"itp",code:"ITP-01",activity:"Masonry",standard:"Spec 04",point:"hold",criteria:["Level","Strength"]} satisfies SitePayload;
const evidence={link:null,photos:[]};
const ir={...info,kind:"ir",code:"IR-01",planId:itp.code,location:"A",evidence,
  checks:itp.criteria.map(label=>({label,result:"pass" as const,note:""}))} satisfies SitePayload;
const mir={...ir,kind:"mir",code:"MIR-01",material:"Block",batch:"Lot 1",supplier:"Supplier",receiptId:null} satisfies SitePayload;
const ncr={...info,kind:"ncr",code:"NCR-01",inspectionId:ir.code,location:"A",priority:"high",
  assigneeId:"team",due:"2026-04-10",evidence} satisfies SitePayload;
function run(v:SiteView,cmd:SiteCommand,id="new"){
  return changeSite(v,cmd,{id,at:now,by:members.find(m=>m.id===v.userId)!.name});
}
function apply(v:SiteView,cmd:SiteCommand,id?:string){
  const result=run(v,cmd,id);
  if("error" in result)throw Error(result.error);
  return result;
}
const draft=(v:SiteView,payload:SitePayload)=>apply(v,{action:"save",payload},payload.code);
const submit=(v:SiteView,id:string)=>apply(v,{action:"submit",id});
const approve=(v:SiteView,id:string)=>apply(v,{action:"approve",id,note:""});
const post=(v:SiteView,p:SitePayload)=>approve(submit(draft(v,p),p.code),p.code);
const planned=()=>post(blank(),itp);

describe("site quality",()=>{
  it("preserves authors and reviewer reasons while resubmitting a returned plan",()=>{
    const a=draft(as(blank(),"author"),itp);
    expect(a.revision).toBe(1);
    expect(a.entries[0]).toMatchObject({author:"Inspector",authorId:"author",status:"draft",history:[{action:"save",userId:"author"}]});
    const b=submit(a,itp.code);
    expect(run(b,{action:"approve",id:itp.code,note:""})).toEqual({error:"permission"});
    const c=as(b,"lead");
    expect(run(c,{action:"return",id:itp.code,note:" "})).toEqual({error:"reason"});
    const d=apply(c,{action:"return",id:itp.code,note:"Update basis"});
    expect(d.entries[0]?.status).toBe("returned");
    const e=apply(d,{action:"save",id:itp.code,payload:{...itp,standard:"Revised"}});
    const f=approve(submit(e,itp.code),itp.code);
    expect(f.revision).toBe(6);
    expect(f.entries[0]).toMatchObject({status:"approved",author:"Inspector",authorId:"author",standard:"Revised"});
    expect(f.entries[0]?.history.map(event=>event.action)).toEqual(["save","submit","return","save","submit","approve"]);
    expect(f.entries[0]?.history[2]).toMatchObject({by:"Lead",userId:"lead",note:"Update basis"});
    expect(a.entries[0]?.history).toHaveLength(1);
    expect(run(f,{action:"save",id:itp.code,payload:itp})).toEqual({error:"closed"});
    expect(run(f,{action:"submit",id:itp.code})).toEqual({error:"closed"});
  });
  it("checks permissions, duplicate codes, IDs, calendar dates and distinct ITP criteria",()=>{
    expect(run({...as(blank(),"team"),editor:false},{action:"save",payload:itp})).toEqual({error:"permission"});
    const v=draft(blank(),itp);
    const preview=(diff:Partial<typeof itp>)=>previewSite(v,{action:"save",payload:{...itp,code:"ITP-02",...diff}});
    expect(preview({code:"  itp-01 "})).toBe("duplicate");
    expect(preview({date:"2026-02-29"})).toBe("date");
    expect(preview({date:"2028-02-29"})).toBeNull();
    for(const criteria of [[],["x"," "],["Å"," A\u030A "],["x".repeat(501)],Array.from({length:81},(_,i)=>String(i))]){
      expect(preview({criteria})).toBe("checklist");
    }
    expect(run(v,{action:"save",payload:{...itp,code:"ITP-02"}},itp.code)).toEqual({error:"duplicate"});
    expect(run(v,{action:"submit",id:"gone"})).toEqual({error:"notFound"});
  });
  it("requires the current approved plan, exact checklist, real dates and MIR lot data",()=>{
    const v=planned();
    const inspect=(p:SitePayload)=>previewSite(v,{action:"save",payload:p});
    expect(previewSite(draft(blank(),itp),{action:"save",payload:ir})).toBe("plan");
    expect(inspect({...ir,planId:"gone"})).toBe("plan");
    expect(inspect({...ir,date:"2026-04-01"})).toBe("date");
    expect(inspect({...ir,checks:ir.checks.slice(1)})).toBe("checklist");
    expect(inspect({...ir,checks:[...ir.checks].reverse()})).toBe("checklist");
    expect(inspect({...ir,location:" "})).toBe("invalid");
    for(const field of ["material","batch","supplier"])expect(inspect({...mir,[field]:" "})).toBe("invalid");
    expect(approve(submit(draft(v,mir),mir.code),mir.code).entries.at(-1)?.status).toBe("approved");
  });
  it("checks all submitted results and saves photo and checklist evidence for each attempt",()=>{
    const v=planned(),first=ir.checks[0]!,last=ir.checks[1]!;
    for(const result of ["pending","na"] as const){
      const test=draft(v,{...ir,checks:[first,{...last,result}]});
      expect(run(test,{action:"submit",id:ir.code})).toEqual({error:result==="pending"?"incomplete":"reason"});
    }
    const na=ir.checks.map(c=>({...c,result:"na" as const,note:"Not applicable"}));
    const allNa=draft(v,{...ir,checks:na});
    expect(run(allNa,{action:"submit",id:ir.code})).toEqual({error:"incomplete"});
    expect(post(v,{...ir,checks:[first,na[1]!]}).entries.at(-1)?.status).toBe("approved");
    const photos=["befe246f-1b9e-4a10-8efd-f1bce5717d9e"];
    const rejected={...ir,checks:[first,{...last,result:"fail" as const,note:"Cracks"}],evidence:{link:null,photos}};
    const review=submit(draft(v,rejected),ir.code);
    expect(run(review,{action:"approve",id:ir.code,note:""})).toEqual({error:"failed"});
    const returned=apply(review,{action:"return",id:ir.code,note:"Replace cracked blocks"});
    const revised=apply(returned,{action:"save",id:ir.code,payload:ir});
    const accepted=approve(submit(revised,ir.code),ir.code);
    const events=accepted.entries.at(-1)!.history.filter(e=>e.action==="submit");
    expect(events[0]).toMatchObject({checks:rejected.checks,photos});
    expect(events[0]!.checks![1]).not.toBe(rejected.checks[1]);
    expect(events[0]!.photos).not.toBe(photos);
    expect(events[1]).toMatchObject({checks:ir.checks,photos:[]});
  });
  it("requires and verifies NCR corrective actions, including multiple findings and reopenings",()=>{
    const v=submit(draft(planned(),ir),ir.code);
    const one=submit(draft(v,ncr),ncr.code);
    expect(one.entries.at(-1)?.status).toBe("open");
    expect(run(one,{action:"approve",id:ir.code,note:""})).toEqual({error:"ncrActive"});
    const fix:SiteCommand={action:"remedy",id:ncr.code,note:"Repaired",photos:[]};
    const close={action:"close",id:ncr.code,note:"Checked"} as const;
    expect(run(one,close)).toEqual({error:"closed"});
    expect(run(as(one,"author"),fix)).toEqual({error:"permission"});
    const repaired=apply(as(one,"team"),fix);
    expect(run(repaired,close)).toEqual({error:"permission"});
    expect(activeNcr(repaired.entries,ir.code)).toHaveLength(1);
    expect(run(as(repaired,"lead"),{action:"approve",id:ir.code,note:""})).toEqual({error:"ncrActive"});
    const checked=apply(as(repaired,"lead"),close);
    const ok=approve(checked,ir.code);
    expect(siteAccepted(ok.entries,ir.code)).toBe(true);
    expect(siteAccepted(ok.entries,itp.code)).toBe(false);
    const reopened=apply(ok,{action:"reopen",id:ncr.code,note:"Recurrence"});
    const both=submit(draft(reopened,{...ncr,code:"NCR-02",due:"2026-04-11"}),"NCR-02");
    expect(activeNcr(both.entries,ir.code)).toHaveLength(2);
    expect(siteAccepted(both.entries,ir.code)).toBe(false);
    expect(siteMetrics(both.entries,"2026-04-11")).toEqual({itp:1,ir:1,mir:0,accepted:0,waiting:0,open:2,late:1,closed:0});
    const partial=apply(apply(both,fix),close);
    expect(siteAccepted(partial.entries,ir.code)).toBe(false);
    expect(siteMetrics(partial.entries,"2026-04-11")).toMatchObject({open:1,late:0,closed:1});
  });
  it("refuses invalid assignments, dates, related records, photos and empty model references",()=>{
    const v=planned();
    const valid={...ncr,inspectionId:null};
    const check=(p:SitePayload)=>previewSite(v,{action:"save",payload:p});
    expect(check(valid)).toBeNull();
    expect(check({...valid,assigneeId:"unavailable"})).toBe("assignee");
    expect(check({...valid,due:"2026-03-01"})).toBe("date");
    expect(check({...valid,inspectionId:itp.code})).not.toBeNull();
    expect(check({...valid,evidence:{link:null,photos:["bad-id"]}})).toBe("photo");
    const photo="befe246f-1b9e-4a10-8efd-f1bce5717d9e";
    expect(check({...valid,evidence:{link:null,photos:[photo,photo.toUpperCase()]}})).toBe("photo");
    const link={versionId:"model-id",revision:0,task:"",guid:""};
    expect(check({...valid,evidence:{link,photos:[]}})).toBe("model");
    expect(check({...valid,evidence:{link:{...link,task:"M1"},photos:[]}})).toBeNull();
    expect(check({...valid,evidence:{link:{...link,task:"M1",revision:-1},photos:[]}})).toBe("model");
  });
  it("isolates saved records from the source form and checks plan dates independently",()=>{
    const criteria=[...itp.criteria];
    const v=post(blank(),{...itp,criteria});
    criteria.reverse();
    const input={...ir,checks:ir.checks.map(c=>({...c}))};
    const w=draft(v,input);
    input.checks[0]!.note="Unsubmitted edits";
    const review=submit(w,ir.code);
    expect(review.entries.at(-1)?.history.at(-1)?.checks).toEqual(ir.checks);
    const future=post(review,{...itp,code:"ITP-02",date:"2027-01-01"});
    const sameCodeOtherKind={...mir,code:ir.code};
    expect(previewSite(future,{action:"save",payload:sameCodeOtherKind})).toBeNull();
    expect(previewSite(future,{action:"save",payload:{...mir,planId:"ITP-02"}})).toBe("date");
    expect(approve(future,ir.code).entries.at(-1)?.status).toBe("approved");
  });
  it("checks state, authority, evidence and reasons at every NCR review",()=>{
    const id=ncr.code,photos=["befe246f-1b9e-4a10-8efd-f1bce5717d9e"];
    const v=submit(draft(blank(),{...ncr,inspectionId:null}),id);
    const fix={action:"remedy",id,note:"Repair 1",photos} as const;
    const check={action:"close",id,note:"Verified"} as const;
    const reopen={action:"reopen",id,note:"Still defective"} as const;
    expect(run(v,reopen)).toEqual({error:"closed"});
    expect(run(v,{...fix,note:" "})).toEqual({error:"reason"});
    expect(run(v,{...fix,photos:["not-a-uuid"]})).toEqual({error:"photo"});
    expect(run(v,{...fix,note:"x".repeat(2001)})).toEqual({error:"reason"});
    expect(run({...as(v,"team"),editor:false},fix)).toEqual({error:"permission"});
    const repaired=apply(as(v,"team"),fix);
    photos.length=0;
    expect(repaired.entries[0]?.history.at(-1)?.photos).toHaveLength(1);
    expect(run(repaired,reopen)).toEqual({error:"permission"});
    const lead=as(repaired,"lead");
    expect(run(lead,fix)).toEqual({error:"closed"});
    expect(run(lead,{...check,note:" "})).toEqual({error:"reason"});
    expect(run(lead,{...reopen,note:""})).toEqual({error:"reason"});
    const done=apply(apply(apply(lead,reopen),{...fix,note:"Repair 2"}),check);
    expect(done.entries[0]?.history.map(e=>e.action)).toEqual(["save","submit","remedy","reopen","remedy","close"]);
    expect(run(done,check)).toEqual({error:"closed"});
  });
  it("separates review queue, NCR deadlines and acceptance across MIR and IR",()=>{
    const v=post(planned(),mir);
    const w=submit(draft(v,ir),ir.code);
    const proposed=draft(w,{...ncr,inspectionId:mir.code});
    expect(siteAccepted(proposed.entries,mir.code)).toBe(true);
    expect(siteAccepted(proposed.entries,ir.code)).toBe(false);
    const finding=submit(proposed,ncr.code);
    const repaired=apply(finding,{action:"remedy",id:ncr.code,note:"Changed material",photos:[]});
    expect(siteMetrics(repaired.entries,ncr.due)).toEqual({itp:1,ir:1,mir:1,accepted:0,open:1,late:0,closed:0,waiting:2});
    expect(siteMetrics(repaired.entries,"2026-04-11").late).toBe(1);
    const closed=apply(approve(repaired,ir.code),{action:"close",id:ncr.code,note:"Accepted"});
    expect(siteMetrics(closed.entries,"2026-04-11")).toEqual({itp:1,ir:1,mir:1,accepted:2,open:0,late:0,closed:1,waiting:0});
    expect(siteAccepted(closed.entries,mir.code)).toBe(true);
  });
  it("bounds form inputs, including photo count, link fields and check notes",()=>{
    const v=planned(),save=(payload:SitePayload)=>previewSite(v,{action:"save",payload});
    expect(save({...itp,code:"A".repeat(81)})).toBe("invalid");
    expect(save({...ir,title:"T".repeat(251)})).toBe("invalid");
    expect(save({...ir,checks:ir.checks.map(c=>({...c,note:"N".repeat(501)}))})).toBe("checklist");
    const photos=Array.from({length:7},(_,i)=>"befe246f-1b9e-4a10-8efd-f1bce5717d9"+i);
    const link={versionId:"v",revision:0,guid:"A".repeat(22),task:""};
    expect(save({...ir,evidence:{link,photos}})).toBe("photo");
    expect(save({...ir,evidence:{link,photos:photos.slice(1)}})).toBeNull();
    for(const override of [{versionId:" "},{revision:1.5},{task:"A".repeat(81)},{guid:"x".repeat(23)}]){
      expect(save({...ir,evidence:{link:{...link,...override},photos:[]}})).toBe("model");
    }
  });
});
