import type {SiteCheck,SiteEvent,SiteInspection,SitePayload,SitePlan} from "@sitekeep/shared";
import {formatDate} from "../../shared/lib/format";

export type InspectionRecord=SitePlan|SiteInspection;
export type InspectionDraft=Exclude<SitePayload,{kind:"ncr"}>;
const fold=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d").replace(/\s+/g," ").trim();
export function inspectionMatches(query:string,fields:(string|undefined)[]){
  return fold(fields.join(" ")).includes(fold(query));
}

export function planChecks(plan?:SitePlan):SiteCheck[]{
  return plan?.criteria.map(label=>({label,result:"pending",note:""}))??[];
}

export function inspectionDraft(mode:InspectionRecord["kind"],plan?:SitePlan,entry?:InspectionRecord):InspectionDraft{
  if(entry){
    const {id,status,author,authorId,updatedAt,history,...data}=entry;
    return data;
  }
  const now=new Date();
  const date=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const common={code:"",title:"",date,note:""};
  if(mode==="itp")return {...common,kind:"itp",point:"hold",activity:"",standard:"",criteria:[""]};
  const base={...common,planId:plan?.id??"",location:"",evidence:{link:null,photos:[]},checks:planChecks(plan)};
  return mode==="ir"?{...base,kind:"ir"}:{...base,kind:"mir",material:"",batch:"",supplier:"",receiptId:null};
}

// Each snapshot gets one row per check so large checklists remain printable.
export function inspectionHistory(events:SiteEvent[],label:(key:SiteEvent["action"]|"photo"|SiteCheck["result"])=>string){
  return events.flatMap(event=>[
    [formatDate(event.at),event.by,label(event.action),event.note],
    ...event.photos.map(id=>["","",label("photo"),id]),
    ...(event.checks??[]).map((c,i)=>["",(i+1)+". "+c.label,label(c.result),c.note])
  ]);
}
