import {randomUUID} from "node:crypto";
import {and,eq,isNotNull} from "drizzle-orm";
import {z} from "zod";
import type {FastifyInstance} from "fastify";
import {siteAccepted,changeField,fieldView,fieldFinance,type FieldData,type ExecutionView,type PortfolioRow} from "@sitekeep/shared";
import {audit} from "../../core/platform/audit.js";
import {badRequest,forbidden,notFound} from "../../core/platform/http.js";
import {costRecords,executionBooks,projects,siteBooks} from "../../db/schema.js";
import type {Db} from "../../db/index.js";
import {msg} from "../../i18n/index.js";
import {revision,staleBook} from "../boq.js";
import {estimateAccess} from "../quotation-access.js";
import {context} from "./coordination.js";

const uuid=z.string().uuid().toLowerCase();
const label=(limit:number)=>z.string().trim().min(1).max(limit);
const money=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const quantity=z.number().finite().min(-1e12).max(1e12);
const quantities=z.array(z.object({id:uuid,quantity}).strict()).max(5000);
const addition=z.object({id:uuid,group:uuid,code:label(100),name:label(1000),unit:label(50),
  rate:z.number().finite().min(0).max(1e12),quantity}).strict();
const meta={code:label(80),title:label(250),note:z.string().trim().max(1500),date:label(10)};
const payload=z.discriminatedUnion("kind",[
  z.object({...meta,kind:z.literal("variation"),changes:quantities,additions:z.array(addition).max(5000)}).strict(),
  z.object({...meta,kind:z.literal("certificate"),inspectionIds:z.array(uuid).max(30).optional(),start:label(10),end:label(10),quantities}).strict(),
  z.object({...meta,kind:z.literal("payment"),certificateId:uuid,amount:money}).strict(),
]);
const finance=z.discriminatedUnion("kind",[
  z.object({...meta,kind:z.literal("advance"),amount:money}).strict(),
  z.object({...meta,kind:z.literal("refund"),amount:money}).strict(),
  z.object({...meta,kind:z.literal("release"),requestId:uuid,amount:money}).strict(),
  z.object({...meta,kind:z.literal("request"),certificateId:uuid,owner:label(250),contractNo:label(250),packageName:label(250),
    invoice:z.string().trim().max(250),attachments:z.string().trim().max(1000),
    recovery:money,retention:money,deduction:money,tax:money,vat:money.nullable(),variationValue:money.nullable().optional()}).strict(),
]);
const command=z.discriminatedUnion("action",[
  z.object({revision,action:z.literal("financeSave"),id:uuid.optional(),payload:finance}).strict(),
  z.object({revision,action:z.literal("financeApprove"),id:uuid}).strict(),
  z.object({revision,action:z.literal("financeReject"),id:uuid,reason:label(1000)}).strict(),
  z.object({revision,action:z.literal("save"),id:uuid.optional(),payload}).strict(),
  z.object({revision,action:z.literal("approve"),id:uuid}).strict(),
  z.object({revision,action:z.literal("reject"),id:uuid,reason:label(1000)}).strict(),
  z.object({revision,action:z.literal("budget"),amount:money.nullable(),note:label(1000)}).strict(),
]);
const invalid=(issue:string)=>badRequest(msg("coordination:estimates.invalid"),{issue});

// Only load field data through a parent contract scoped to this project.
export async function readExecution(db:Db,pid:string,contractId:string,admin:boolean){
  const [result]=await db.select({record:costRecords,book:executionBooks}).from(costRecords)
    .leftJoin(executionBooks,eq(executionBooks.contractId,costRecords.id))
    .where(and(eq(costRecords.projectId,pid),eq(costRecords.id,uuid.parse(contractId))));
  if(!result)throw notFound();
  return viewOf(result.record,result.book,admin);
}

function viewOf(record:typeof costRecords.$inferSelect,book:typeof executionBooks.$inferSelect|null,admin:boolean){
  if(record.stage!=="contract"||!record.finalizedAt)throw invalid("closed");
  const {projectId:_,updatedAt,finalizedAt,...fields}=record;
  return fieldView({...fields,updatedAt:updatedAt.toISOString(),finalizedAt:finalizedAt!.toISOString()},
    book?.revision??0,book?.data??{entries:[],budgets:[]},admin);
}

async function presentExecution(db:Db,pid:string,userId:string,v:ExecutionView):Promise<ExecutionView>{
  if(v.admin||!v.entries.some(e=>e.kind==="certificate"&&e.inspectionIds?.length))return v;
  const [site]=await db.select({editors:siteBooks.editors}).from(siteBooks).where(eq(siteBooks.projectId,pid));
  if(site?.editors.includes(userId))return v;
  return {...v,entries:v.entries.map(e=>{
    if(e.kind!=="certificate"||!e.inspectionIds?.length)return e;
    const {inspectionIds:_,...entry}=e;
    return {...entry,restrictedInspections:true};
  })};
}

export async function executionRoutes(api:FastifyInstance,db:Db,root:string){
  api.get<{Params:{pid:string}}>(root+"/portfolio",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid}=req.params;
    const {admin}=await estimateAccess(db,await context(db,pid,req.user!));
    const rows=await db.select({record:costRecords,book:executionBooks}).from(costRecords)
      .leftJoin(executionBooks,eq(executionBooks.contractId,costRecords.id))
      .where(and(eq(costRecords.projectId,pid),eq(costRecords.stage,"contract"),isNotNull(costRecords.finalizedAt)))
      .orderBy(costRecords.number);
    return rows.map(({record,book}):PortfolioRow=>{
      const v=viewOf(record,book,admin);
      const {id,number,title,parentId,bookRevision,total,content}=v.contract;
      return {id,number,title,party:content.party,date:content.date,parentId,bookRevision,original:total,
        revised:v.revised,certified:v.certified,paid:v.paid,budget:v.budget,revision:v.revision,...fieldFinance(v)};
    });
  });
  const path=root+"/execution/:contractId";
  type Params={Params:{pid:string;contractId:string}};
  api.get<Params>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid,contractId}=req.params;
    const {admin}=await estimateAccess(db,await context(db,pid,req.user!));
    return presentExecution(db,pid,req.user!.id,await readExecution(db,pid,contractId,admin));
  });
  api.post<Params>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid,contractId}=req.params;
    const input=command.parse(req.body);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const {admin}=await estimateAccess(tx,await context(tx,pid,req.user!));
      if(input.action!=="save"&&input.action!=="financeSave"&&!admin)throw forbidden();
      const view=await readExecution(tx,pid,contractId,admin);
      if(view.revision!==input.revision)throw staleBook();
      const by=req.user!.name,at=new Date().toISOString(),id=randomUUID();
      const next=changeField(view,input,{by,at,id});
      if("error" in next)throw invalid(next.error);
      const entry=input.action==="budget"?undefined:input.action.startsWith("finance")?next.finance?.at(-1):next.entries.at(-1);
      // Serialised with QA decisions, including reopening a previously closed NCR.
      // Check the exact certificate again when money is released, even for older drafts.
      if(entry&&entry.status!=="rejected"){
        const request=entry.kind==="release"?next.finance?.find(r=>r.id===entry.requestId):null;
        const certificateId=entry.kind==="payment"||entry.kind==="request"?entry.certificateId:
          request?.kind==="request"?request.certificateId:null;
        const cert=entry.kind==="certificate"?entry:certificateId?next.entries.find(c=>c.id===certificateId):null;
        const ids=cert?.kind==="certificate"?cert.inspectionIds??[]:[];
        const previous=entry.kind==="certificate"?view.entries.find(c=>c.id===entry.id):null;
        if(ids.length||(previous?.kind==="certificate"&&previous.inspectionIds?.length)){
          const [book]=await tx.select().from(siteBooks).where(eq(siteBooks.projectId,pid));
          if(entry.kind==="certificate"&&!admin&&!book?.editors.includes(req.user!.id))throw forbidden();
          if(new Set(ids).size!==ids.length||ids.some(id=>!siteAccepted(book?.entries??[],id)))throw invalid("siteHold");
        }
      }
      const data:FieldData={entries:next.entries,budgets:next.budgets,finance:next.finance??[]};
      const values={revision:next.revision,data};
      await tx.insert(executionBooks).values({contractId,...values})
        .onConflictDoUpdate({target:executionBooks.contractId,set:values});
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"execution."+input.action,
        targetType:"project",targetId:pid,details:{contractId,revision:next.revision,
          ...(entry?{id:entry.id,kind:entry.kind,status:entry.status}:{})}});
      return presentExecution(tx,pid,req.user!.id,next);
    });
  });
}
