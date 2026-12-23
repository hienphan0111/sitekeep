import {and,eq,isNotNull} from "drizzle-orm";
import {siteAccepted,siteMetrics,type FieldEntry,type SiteAction,type SiteEntry,type SiteOverview} from "@sitekeep/shared";
import type {Db} from "../db/index.js";
import {costRecords,estimateBooks,executionBooks,siteBooks,supplyBooks} from "../db/schema.js";
import {badRequest} from "../core/platform/http.js";
import {msg} from "../i18n/index.js";
import {viaOutsideConnection} from "../core/security/security-classes.js";
import {requireModule} from "../projects/modules.js";
import type {Ctx} from "./routes/coordination.js";

const linked=(e:FieldEntry)=>e.kind==="certificate"&&e.status==="approved"?e.inspectionIds??[]:[];
const held=(entries:FieldEntry[],records:SiteEntry[])=>entries.filter(e=>linked(e).some(id=>!siteAccepted(records,id))).length;

// Both settlement paths use the same project lock as site reviews. A draft
// created before an NCR was opened must be rechecked before finalization.
export async function requireAcceptedContract(db:Db,pid:string,contractId:string){
  const [contract]=await db.select({data:executionBooks.data}).from(executionBooks)
    .innerJoin(costRecords,eq(costRecords.id,executionBooks.contractId))
    .where(and(eq(costRecords.projectId,pid),eq(costRecords.id,contractId)));
  if(!contract?.data.entries.some(e=>linked(e).length))return;
  const [site]=await db.select({entries:siteBooks.entries}).from(siteBooks).where(eq(siteBooks.projectId,pid));
  if(held(contract.data.entries,site?.entries??[]))throw badRequest(msg("coordination:estimates.invalid"),{issue:"siteHold"});
}

// A home page summary must not expose amounts, inspection identifiers to cost-only
// users, IFC links, photos or notes. Assignments are always scoped to the caller.
export async function siteOverview(db:Db,ctx:Ctx):Promise<SiteOverview>{
  const {project:{id:pid},user:{id},isProjectAdmin:admin}=ctx.a;
  const result:SiteOverview={quality:null,cost:null};
  requireModule(ctx.a,"coordination");
  if(viaOutsideConnection(ctx.a))return result;
  const [site]=await db.select().from(siteBooks).where(eq(siteBooks.projectId,pid));
  const canView=admin||!!site?.editors.includes(id);
  const rows=site?.entries??[];
  if(canView){
    const {open,waiting,accepted}=siteMetrics(rows,new Date().toISOString().slice(0,10));
    const actions:SiteAction[]=[];
    for(const e of rows){
      const assigned=e.kind==="ncr"&&e.status==="open"&&(e.assigneeId===id||admin);
      const review=admin&&(e.status==="submitted"||e.status==="remedied");
      const returned=e.status==="returned"&&e.authorId===id;
      if(assigned||review||returned)actions.push({id:e.id,kind:e.kind,code:e.code,title:e.title,status:e.status,
        due:e.kind==="ncr"?e.due:null});
    }
    actions.sort((a,b)=>(a.due??"9999").localeCompare(b.due??"9999"));
    result.quality={open,waiting,accepted,actions};
  }
  if(!admin){
    const [estimate]=await db.select({editors:estimateBooks.editors}).from(estimateBooks).where(eq(estimateBooks.projectId,pid));
    if(!estimate?.editors.includes(id))return result;
  }
  const contracts=await db.select({id:costRecords.id,number:costRecords.number,data:executionBooks.data}).from(costRecords)
    .leftJoin(executionBooks,eq(costRecords.id,executionBooks.contractId))
    .where(and(eq(costRecords.projectId,pid),eq(costRecords.stage,"contract"),isNotNull(costRecords.finalizedAt)))
    .orderBy(costRecords.number);
  const [supply]=await db.select({entries:supplyBooks.entries}).from(supplyBooks).where(eq(supplyBooks.projectId,pid));
  const cost:NonNullable<SiteOverview["cost"]>={contracts:contracts.length,drafts:0,blocked:canView?[]:null,
    procurement:supply?.entries.filter(e=>e.status==="draft").length??0};
  for(const {id,number,data} of contracts){
    if(!data)continue;
    cost.drafts+=data.entries.filter(e=>e.status==="draft").length+(data.finance?.filter(e=>e.status==="draft").length??0);
    if(cost.blocked){
      const count=held(data.entries,rows);
      if(count)cost.blocked.push({id,number,count});
    }
  }
  result.cost=cost;
  return result;
}
