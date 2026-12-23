import type {SiteEntry,SiteInspection,SiteNcr} from "@sitekeep/shared";
import type {Plan} from "./timeline";

type RecordLink={
  id:string;code:string;kind:"ir"|"mir"|"ncr";revision:number;viaInspection:boolean;
  state:"held"|"accepted"|"pending"|"open"|"remedied";
  problem:"task"|"guid"|"revision"|null;
};
type Group={code:string;name:string;records:RecordLink[]};
export type SavedPlan=Pick<Plan,"revision"|"tasks">;

export function siteByTask(entries:SiteEntry[],version:string,plan:SavedPlan){
  const inspections=new Map(entries.filter((e):e is SiteInspection=>e.kind==="ir"||e.kind==="mir").map(e=>[e.id,e]));
  const active=entries.filter((e):e is SiteNcr=>e.kind==="ncr"&&(e.status==="open"||e.status==="remedied"));
  // Blocking follows the source inspection even when the NCR itself has a different model link.
  const blocked=new Set(active.map(n=>n.inspectionId));
  const tasks=new Map(plan.tasks.map((task,index)=>[task.code,{task,index}]));
  const groups=new Map<string,Group>();
  const counts={inspections:0,held:0,ncr:0,stale:0};
  for(const entry of [...inspections.values(),...active]){
    const source=entry.kind==="ncr"&&entry.inspectionId?inspections.get(entry.inspectionId):undefined;
    const link=entry.evidence.link??source?.evidence.link;
    if(!link?.task||link.versionId!==version)continue;
    const task=tasks.get(link.task)?.task;
    const group:Group=groups.get(link.task)??{code:link.task,name:task?.name??"",records:[]};
    const problem=!task?"task":link.guid&&!task.guids.includes(link.guid)?"guid":link.revision!==plan.revision?"revision":null;
    const state=entry.kind==="ncr"?(entry.status==="remedied"?"remedied":"open"):
      blocked.has(entry.id)?"held":entry.status==="approved"?"accepted":"pending";
    group.records.push({id:entry.id,code:entry.code,kind:entry.kind,viaInspection:!entry.evidence.link,
      revision:link.revision,problem,state});
    groups.set(link.task,group);
    if(entry.kind==="ncr")counts.ncr++;
    else counts.inspections++;
    if(state==="held")counts.held++;
    if(problem)counts.stale++;
  }
  const rank=(g:Group)=>tasks.get(g.code)?.index??plan.tasks.length;
  return {...counts,groups:[...groups.values()].sort((a,b)=>rank(a)-rank(b))};
}
