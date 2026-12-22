import {randomUUID} from "node:crypto";
import {and,eq} from "drizzle-orm";
import {z} from "zod";
import type {FastifyInstance} from "fastify";
import {changeField,fieldView,type FieldData} from "@sitekeep/shared";
import {audit} from "../../core/platform/audit.js";
import {badRequest,forbidden,notFound} from "../../core/platform/http.js";
import {costRecords,executionBooks,projects} from "../../db/schema.js";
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
  z.object({...meta,kind:z.literal("certificate"),start:label(10),end:label(10),quantities}).strict(),
  z.object({...meta,kind:z.literal("payment"),certificateId:uuid,amount:money}).strict(),
]);
const command=z.discriminatedUnion("action",[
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
  const {record,book}=result;
  if(record.stage!=="contract"||!record.finalizedAt)throw invalid("closed");
  const {projectId:_,updatedAt,finalizedAt,...fields}=record;
  return fieldView({...fields,updatedAt:updatedAt.toISOString(),finalizedAt:finalizedAt!.toISOString()},
    book?.revision??0,book?.data??{entries:[],budgets:[]},admin);
}

export async function executionRoutes(api:FastifyInstance,db:Db,root:string){
  const path=root+"/execution/:contractId";
  type Params={Params:{pid:string;contractId:string}};
  api.get<Params>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid,contractId}=req.params;
    const {admin}=await estimateAccess(db,await context(db,pid,req.user!));
    return readExecution(db,pid,contractId,admin);
  });
  api.post<Params>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid,contractId}=req.params;
    const input=command.parse(req.body);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const {admin}=await estimateAccess(tx,await context(tx,pid,req.user!));
      if(input.action!=="save"&&!admin)throw forbidden();
      const view=await readExecution(tx,pid,contractId,admin);
      if(view.revision!==input.revision)throw staleBook();
      const by=req.user!.name,at=new Date().toISOString(),id=randomUUID();
      const next=changeField(view,input,{by,at,id});
      if("error" in next)throw invalid(next.error);
      const data:FieldData={entries:next.entries,budgets:next.budgets};
      const values={revision:next.revision,data};
      await tx.insert(executionBooks).values({contractId,...values})
        .onConflictDoUpdate({target:executionBooks.contractId,set:values});
      const entry=input.action==="budget"?undefined:next.entries.at(-1);
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"execution."+input.action,
        targetType:"project",targetId:pid,details:{contractId,revision:next.revision,
          ...(entry?{id:entry.id,kind:entry.kind,status:entry.status}:{})}});
      return next;
    });
  });
}
