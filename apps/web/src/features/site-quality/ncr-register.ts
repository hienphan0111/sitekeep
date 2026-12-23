import type {SiteNcr,SitePayload,SiteInspection,SiteView} from "@sitekeep/shared";

type Filter={query?:string;priority?:string;status?:string;assigneeId?:string;late?:boolean};
const normalize=(s:string)=>s.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d").replace(/\s+/g," ");
export const isLate=(e:SiteNcr,day:string)=>(e.status==="open"||e.status==="remedied")&&e.due<day;

export function filterNcr(entries:SiteNcr[],filters:Filter,people:Map<string,string>,sources:Map<string,string>,day:string){
  const {query="",priority,status,assigneeId,late}=filters;
  const text=normalize(query),guid=/^[0-3][0-9A-Za-z_$]{21}$/.test(query.trim());
  return entries.filter(e=>{
    if((priority&&e.priority!==priority)||(status&&e.status!==status)||(assigneeId&&e.assigneeId!==assigneeId)||
      (late&&!isLate(e,day)))return false;
    if(!text)return true;
    const link=e.evidence.link;
    if(guid)return link?.guid===query.trim();
    return normalize([e.code,e.title,e.location,e.note,people.get(e.assigneeId),link?.task,link?.guid,
      e.inspectionId?sources.get(e.inspectionId):""].join(" ")).includes(text);
  });
}

export type NcrAction="edit"|"submit"|"remedy"|"close"|"reopen";
export type NcrDraft=Extract<SitePayload,{kind:"ncr"}>;

export function ncrActions(e:SiteNcr,v:Pick<SiteView,"admin"|"editor"|"userId">):NcrAction[]{
  if(e.status==="draft"&&(v.admin||v.editor))return ["edit","submit"];
  if(e.status==="open"&&(v.admin||(v.editor&&v.userId===e.assigneeId)))return ["remedy"];
  if(e.status==="remedied"&&v.admin)return ["close","reopen"];
  if(e.status==="closed"&&v.admin)return ["reopen"];
  return [];
}

export function bindInspection(p:NcrDraft,source:Pick<SiteInspection,"id"|"location"|"evidence">|undefined):NcrDraft{
  if(!source)return {...p,inspectionId:null};
  return {...p,inspectionId:source.id,location:source.location,evidence:{...p.evidence,link:source.evidence.link}};
}

export const priorities=["normal","high","critical"] as const;
export function today(){
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
