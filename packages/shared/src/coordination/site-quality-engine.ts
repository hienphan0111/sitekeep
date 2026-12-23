import type {
  SiteCommand,SiteEntry,SiteEvent,SiteIssue,SiteNcr,SitePayload,SiteState,SiteView,
} from "./site-quality.js";

const key=(s:string)=>s.normalize("NFC").trim().toLowerCase().replace(/\s+/g," ");
const text=(s:string,max=250)=>!!s.trim()&&s.length<=max;
const validDate=(s:string)=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;

const photoId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function photosValid(photos:string[]){
  return photos.length<=6&&photos.every(p=>photoId.test(p))&&new Set(photos.map(p=>p.toLowerCase())).size===photos.length;
}

const outstanding=(e:SiteEntry):e is SiteNcr=>e.kind==="ncr"&&(e.status==="open"||e.status==="remedied");
const approvedInspection=(e:SiteEntry)=>(e.kind==="ir"||e.kind==="mir")&&e.status==="approved";

export function activeNcr(entries:SiteEntry[],inspectionId:string):SiteNcr[]{
  return entries.filter((e):e is SiteNcr=>outstanding(e)&&e.inspectionId===inspectionId);
}

// A new or reopened finding suspends acceptance without rewriting the original approval.
export function siteAccepted(entries:SiteEntry[],inspectionId:string):boolean{
  return entries.some(e=>e.id===inspectionId&&approvedInspection(e))&&!activeNcr(entries,inspectionId).length;
}

export function siteMetrics(entries:SiteEntry[],day:string){
  const counts={itp:0,ir:0,mir:0,accepted:0,waiting:0,open:0,late:0,closed:0};
  const blocked=new Set<string>();
  for(const e of entries){
    if(e.kind!=="ncr")counts[e.kind]++;
    if(e.status==="submitted"||e.status==="remedied")counts.waiting++;
    if(e.kind==="ncr"&&e.status==="closed")counts.closed++;
    if(outstanding(e)){
      counts.open++;
      if(e.due<day)counts.late++;
      if(e.inspectionId)blocked.add(e.inspectionId);
    }
  }
  for(const e of entries)if(approvedInspection(e)&&!blocked.has(e.id))counts.accepted++;
  return counts;
}

function validate(v:SiteView,p:SitePayload,id?:string,step:"save"|"submit"|"approve"="save"):SiteIssue|null{
  if(!text(p.code,80)||!text(p.title)||p.note.length>2000)return "invalid";
  if(!validDate(p.date))return "date";
  if(v.entries.some(e=>e.id!==id&&e.kind===p.kind&&key(e.code)===key(p.code)))return "duplicate";
  if(p.kind==="itp"){
    if(!text(p.activity,500)||!text(p.standard,500)||!["hold","witness","review"].includes(p.point))return "invalid";
    if(!p.criteria.length||p.criteria.length>80||p.criteria.some(c=>!text(c,500))||
      new Set(p.criteria.map(key)).size!==p.criteria.length)return "checklist";
    return null;
  }
  if(!text(p.location))return "invalid";
  const {link,photos}=p.evidence;
  if(!photosValid(photos))return "photo";
  if(link&&(!link.versionId.trim()||!Number.isSafeInteger(link.revision)||link.revision<0||
    link.guid.length>22||link.task.length>80||(!link.guid.trim()&&!link.task.trim())))return "model";
  if(p.kind==="ncr"){
    if(!p.note.trim()||!["normal","high","critical"].includes(p.priority))return "invalid";
    if(!validDate(p.due)||p.due<p.date)return "date";
    if(!v.members.some(m=>m.id===p.assigneeId))return "assignee";
    if(p.inspectionId!==null&&!v.entries.some(e=>e.id===p.inspectionId&&(e.kind==="ir"||e.kind==="mir")))return "notFound";
    return null;
  }
  if(p.kind==="mir"&&(!text(p.material)||!text(p.batch)||!text(p.supplier)))return "invalid";
  const plan=v.entries.find(e=>e.id===p.planId);
  if(plan?.kind!=="itp"||plan.status!=="approved")return "plan";
  if(p.date<plan.date)return "date";
  const checks=p.checks;
  if(checks.length!==plan.criteria.length||checks.some((c,i)=>c.label!==plan.criteria[i]||
    c.note.length>500||!["pending","pass","fail","na"].includes(c.result)))return "checklist";
  if(step==="save")return null;
  if(checks.some(c=>c.result==="pending"))return "incomplete";
  if(checks.some(c=>c.result==="na"&&!c.note.trim()))return "reason";
  if(checks.every(c=>c.result==="na"))return "incomplete";
  if(step==="approve"){
    if(checks.some(c=>c.result==="fail"))return "failed";
    if(id&&activeNcr(v.entries,id).length)return "ncrActive";
  }
  return null;
}

export function previewSite(v:SiteView,cmd:SiteCommand):SiteIssue|null{
  const {admin,editor}=v;
  if(!admin&&!editor)return "permission";
  if(!admin&&cmd.action!=="save"&&cmd.action!=="submit"&&cmd.action!=="remedy")return "permission";
  const e=cmd.id===undefined?undefined:v.entries.find(r=>r.id===cmd.id);
  if(cmd.id!==undefined&&!e)return "notFound";
  if("note" in cmd&&(cmd.note.length>2000||(cmd.action!=="approve"&&!cmd.note.trim())))return "reason";
  if(cmd.action==="save"){
    if(e&&e.status!=="draft"&&e.status!=="returned")return "closed";
    if(e&&e.kind!==cmd.payload.kind)return "invalid";
    return validate(v,cmd.payload,e?.id);
  }
  if(!e)return "notFound";
  switch(cmd.action){
    case "submit":
      if(e.status!=="draft"&&e.status!=="returned")return "closed";
      return validate(v,e,e.id,"submit");
    case "return":
      return e.kind!=="ncr"&&e.status==="submitted"?null:"closed";
    case "approve":
      if(e.kind==="ncr"||e.status!=="submitted")return "closed";
      return validate(v,e,e.id,"approve");
    case "remedy":
      if(e.kind!=="ncr"||e.status!=="open")return "closed";
      if(!admin&&e.assigneeId!==v.userId)return "permission";
      return photosValid(cmd.photos)?null:"photo";
    case "close":
      return e.kind==="ncr"&&e.status==="remedied"?null:"closed";
    case "reopen":
      return e.kind==="ncr"&&(e.status==="remedied"||e.status==="closed")?null:"closed";
  }
}

const statuses:Record<SiteCommand["action"],SiteState>={
  save:"draft",submit:"submitted",approve:"approved",return:"returned",remedy:"remedied",close:"closed",reopen:"open"
};

export function changeSite(v:SiteView,cmd:SiteCommand,who:{id:string;by:string;at:string}):SiteView|{error:SiteIssue}{
  const error=previewSite(v,cmd);
  if(error)return {error};
  const prev=cmd.id===undefined?undefined:v.entries.find(e=>e.id===cmd.id);
  if(!prev&&v.entries.some(e=>e.id===who.id))return {error:"duplicate"};
  const data=cmd.action==="save"?structuredClone(cmd.payload):prev!;
  const status=cmd.action==="submit"&&data.kind==="ncr"?"open":statuses[cmd.action];
  const event:SiteEvent={action:cmd.action,by:who.by,userId:v.userId,at:who.at,
    note:("note" in cmd?cmd.note:data.note).trim(),photos:cmd.action==="remedy"?[...cmd.photos]:[]};
  if(cmd.action==="submit"&&data.kind!=="itp"){
    event.photos=[...data.evidence.photos];
    if(data.kind!=="ncr")event.checks=data.checks.map(c=>({...c}));
  }
  const next:SiteEntry={...data,id:prev?.id??who.id,author:prev?.author??who.by,authorId:prev?.authorId??v.userId,
    updatedAt:who.at,status,history:[...(prev?.history??[]),event]};
  return {...v,revision:v.revision+1,entries:[...v.entries.filter(e=>e.id!==next.id),next]};
}
