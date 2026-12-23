import {isDeepStrictEqual} from "node:util";
import {and,desc,eq,gt,lte,or,sql} from "drizzle-orm";
import {z} from "zod";
import type {FastifyInstance} from "fastify";
import {requireAcceptedContract} from "../site-overview.js";
import {executionRoutes,readExecution} from "./execution.js";
import {certifiedContent,freezeEstimate,ledgerTotals,type CostContent,type CostStage,type InputPrice} from "@sitekeep/shared";
import type {AppDeps} from "../../app/deps.js";
import type {AuthUser} from "../../core/security/access.js";
import {badRequest,forbidden,notFound} from "../../core/platform/http.js";
import {audit} from "../../core/platform/audit.js";
import type {Db} from "../../db/index.js";
import {costRecords as records,estimateBooks as books,priceEvents as events,projects} from "../../db/schema.js";
import {msg} from "../../i18n/index.js";
import {revision,staleBook} from "../boq.js";
import {estimateAccess} from "../quotation-access.js";
import {assertBimCondition, loadBimPolicy} from "../../cde/bim-policy.js";
import {context} from "./coordination.js";

export async function recordPriceChanges(tx:Db,projectId:string,revision:number,before:InputPrice[],after:InputPrice[]){
  const old=new Map(before.map(p=>[p.id,p]));
  const rows:(typeof events.$inferInsert)[]=[];
  for(const price of after){
    const prev=old.get(price.id);
    old.delete(price.id);
    if(!isDeepStrictEqual(prev,price))rows.push({projectId,revision,priceId:price.id,event:prev?"updated":"added",price});
  }
  for(const price of old.values())rows.push({projectId,revision,priceId:price.id,event:"removed",price});
  for(let start=0;start<rows.length;start+=500)await tx.insert(events).values(rows.slice(start,start+500));
}

const id=z.string().uuid();
const historyPage=z.object({after:z.coerce.number().int().nonnegative().optional(),priceId:id.optional(),
  limit:z.coerce.number().int().min(1).max(1000).default(1000),
}).strict().refine(q=>(q.after===undefined)===(q.priceId===undefined));
const invalid=()=>badRequest(msg("coordination:estimates.invalid"));
const stages={estimate:"tender",tender:"contract",contract:"settlement",settlement:null} as const;
const belongs=(pid:string)=>eq(records.projectId,pid);
const item=(pid:string,key:string)=>and(belongs(pid),eq(records.id,id.parse(key)));
type Request={params:{pid:string};user?:AuthUser|null};
async function find(db:Db,pid:string,key:string){
  const [row]=await db.select().from(records).where(item(pid,key));
  if(!row)throw notFound();
  return row;
}

export async function costControlRoutes(api:FastifyInstance,{db}:AppDeps,root:string,date:z.ZodType<string>){
  await executionRoutes(api,db,root);
  const path=root+"/ledger";
  type Project={Params:{pid:string}};
  type RecordPath={Params:{pid:string;key:string}};
  const meta=z.object({title:z.string().trim().min(1).max(250),party:z.string().trim().max(250),date,note:z.string().trim().max(2000)});
  const create=z.union([meta.extend({bookRevision:revision}).strict(),meta.extend({parentId:id,executionRevision:revision.optional()}).strict()]);
  const patch=meta.extend({revision,adjustment:z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    lines:z.array(z.object({id,quantity:z.number().min(0).max(1e12),rate:z.number().min(0).max(Number.MAX_SAFE_INTEGER)}).strict()).min(1).max(5000),
  }).strict();
  async function check(conn:Db,req:Request){
    const ctx=await context(conn,req.params.pid,req.user!);
    return estimateAccess(conn,ctx);
  }
  // Serialize with estimate saves, including changes to the roster and the source revision.
  async function write(req:Request,action:string,fn:(tx:Db,admin:boolean)=>Promise<typeof records.$inferSelect>){
    const {pid}=req.params;
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const {admin}=await check(tx,req);
      const row=await fn(tx,admin);
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"estimate."+action,targetType:"project",targetId:pid,
        details:{id:row.id,stage:row.stage,revision:row.revision,bookRevision:row.bookRevision}});
      return row;
    });
  }

  api.get<Project>(root+"/price-history",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    await check(db,req);
    const {pid}=req.params;
    const [book]=await db.select({revision:books.revision}).from(books).where(eq(books.projectId,pid));
    const revision=book?.revision ?? 0;
    const {after,priceId,limit}=historyPage.parse(req.query);
    const cursor=after===undefined?undefined:or(gt(events.revision,after),
      and(eq(events.revision,after),gt(events.priceId,priceId!)));
    const rows=await db.select({price:events.price,event:events.event,revision:events.revision,changedAt:events.changedAt})
      .from(events).where(and(eq(events.projectId,pid),lte(events.revision,revision),cursor))
      .orderBy(events.revision,events.priceId).limit(limit+1);
    const last=rows[limit-1];
    return {revision,events:rows.slice(0,limit),next:rows.length>limit&&last?{after:last.revision,priceId:last.price.id}:null};
  });
  api.get<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    await check(db,req);
    const {id,number,stage,title,bookRevision,revision,parentId,total,updatedAt,updatedBy,finalizedAt,finalizedBy,content}=records;
    return db.select({id,number,stage,title,bookRevision,revision,parentId,total,updatedAt,updatedBy,finalizedAt,finalizedBy,
      party:sql<string>`${content}->>'party'`,date:sql<string>`${content}->>'date'`})
      .from(records).where(belongs(req.params.pid)).orderBy(desc(records.number));
  });
  api.get<RecordPath>(path+"/:key",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    await check(db,req);
    return find(db,req.params.pid,req.params.key);
  });
  api.post<Project>(path,async req=>write(req,"created",async tx=>{
    const projectId=req.params.pid;
    const info=create.parse(req.body);
    let source:CostContent,bookRevision:number,stage:CostStage;
    if("parentId" in info){
      const previous=await find(tx,projectId,info.parentId);
      const next=stages[previous.stage];
      if(!next||!previous.finalizedAt)throw invalid();
      stage=next;
      if(stage==="settlement")await requireAcceptedContract(tx,projectId,previous.id);
      if(info.executionRevision!==undefined){
        const view=await readExecution(tx,projectId,previous.id,false);
        if(view.revision!==info.executionRevision)throw staleBook();
        const snapshot=certifiedContent(view);
        if(!snapshot||view.entries.some(e=>e.kind==="certificate"&&e.status==="approved"&&e.date>info.date))throw invalid();
        source=snapshot;
      }else source=previous.content;
      bookRevision=previous.bookRevision;
    }else{
      const [book]=await tx.select().from(books).where(eq(books.projectId,projectId));
      if(!book||book.revision!==info.bookRevision)throw staleBook();
      const frozen=freezeEstimate(book.data);
      if(!frozen)throw invalid();
      source=frozen;
      bookRevision=book.revision;
      stage="estimate";
    }
    const [last]=await tx.select({number:records.number}).from(records).where(belongs(projectId)).orderBy(desc(records.number)).limit(1);
    const content={...source,party:info.party,note:info.note || (source.adjustment ? source.note : ""),date:info.date,
      ...("executionRevision" in info&&info.executionRevision!==undefined?{executionRevision:info.executionRevision}:{})};
    const totals=ledgerTotals(content);
    if(!totals)throw invalid();
    const [record]=await tx.insert(records).values({projectId,number:(last?.number??0)+1,revision:1,title:info.title,stage,
      parentId:"parentId" in info?info.parentId:null,bookRevision,content,total:totals.total,updatedBy:req.user!.name}).returning();
    return record!;
  }));

  api.put<RecordPath>(path+"/:key",async req=>write(req,"revised",async tx=>{
    const {pid,key}=req.params;
    const input=patch.parse(req.body);
    const prev=await find(tx,pid,key);
    if(prev.finalizedAt || prev.revision!==input.revision)throw staleBook();
    const changes=new Map(input.lines.map(l=>[l.id,l]));
    if(changes.size!==input.lines.length||changes.size!==prev.content.lines.length ||
      (input.adjustment && !input.note) || (prev.stage==="estimate"&&input.adjustment))throw invalid();
    const lines=prev.content.lines.map(l=>{
      const updated=changes.get(l.id);
      if(!updated || (prev.stage==="estimate"&&(updated.quantity!==l.quantity || updated.rate!==l.rate)))throw invalid();
      return {...l,quantity:updated.quantity,rate:updated.rate};
    });
    const content={...prev.content,lines,date:input.date,party:input.party,note:input.note,adjustment:input.adjustment};
    const totals=ledgerTotals(content);
    if(!totals)throw invalid();
    const [saved]=await tx.update(records).set({title:input.title,revision:prev.revision+1,content,total:totals.total,
      updatedAt:new Date(),updatedBy:req.user!.name}).where(item(pid,key)).returning();
    return saved!;
  }));
  api.post<RecordPath>(path+"/:key/finalize",async req=>write(req,"finalized",async(tx,admin)=>{
    if(!admin)throw forbidden();
    const {pid,key}=req.params;
    const input=z.object({revision}).strict().parse(req.body);
    const prev=await find(tx,pid,key);
    if(prev.finalizedAt || prev.revision!==input.revision)throw staleBook();
    if(ledgerTotals(prev.content)?.total!==prev.total)throw invalid();
    assertBimCondition(await loadBimPolicy(tx,pid),"pricedLines",
      prev.content.lines.length>0 && prev.content.lines.every(line=>line.quantity>0 && line.rate>0));
    if(prev.stage==="settlement"&&prev.parentId)await requireAcceptedContract(tx,pid,prev.parentId);
    const now=new Date();
    const [saved]=await tx.update(records).set({revision:prev.revision+1,updatedAt:now,updatedBy:req.user!.name,
      finalizedAt:now,finalizedBy:req.user!.name}).where(item(pid,key)).returning();
    return saved!;
  }));
}
