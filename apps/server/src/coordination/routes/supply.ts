import {randomUUID} from "node:crypto";
import {and,eq,inArray,isNull} from "drizzle-orm";
import type {FastifyInstance} from "fastify";
import {z} from "zod";
import {changeSupply,type SupplyEntry,type SupplyIssue,type SupplyPayload,type SupplyView} from "@sitekeep/shared";
import type {AppDeps} from "../../app/deps.js";
import type {Db} from "../../db/index.js";
import {boqBooks,estimateBooks,files,fileVersions,projects,supplyBooks} from "../../db/schema.js";
import {audit} from "../../core/platform/audit.js";
import {badRequest,forbidden} from "../../core/platform/http.js";
import {msg} from "../../i18n/index.js";
import {ifcVersion,versionModelIndex} from "../../model/service.js";
import {configuration,costReport,revision,staleBook} from "../boq.js";
import {estimateAccess,requireQuoteVersions} from "../quotation-access.js";
import {context,fileVisible,type Ctx} from "./coordination.js";

const uuid=z.string().uuid().toLowerCase();
const label=(length=250)=>z.string().trim().min(1).max(length);
const number=z.number().finite().min(0).max(1e12);
const meta={code:label(80),date:label(10),note:z.string().trim().max(1500)};
const source=z.object({versionId:uuid,revision,code:label(40),usage:number.positive(),quantity:z.number().finite().positive()}).strict();
const link=z.object({versionId:uuid,guid:z.string().regex(/^[0-3][0-9A-Za-z_$]{21}$/).refine(g=>!/^0+$/.test(g))}).strict();
const stock={...meta,orderId:uuid,warehouse:label(),quantity:number};
const payload=z.discriminatedUnion("kind",[
  z.object({...meta,kind:z.literal("request"),inputId:uuid,quantity:number,needBy:label(10),source:source.nullable()}).strict(),
  z.object({...meta,kind:z.literal("order"),requestId:uuid,quantity:number,offerId:uuid.nullable(),supplier:label(),
    price:number,freight:number,delivery:label(10),terms:z.string().trim().max(1000)}).strict(),
  z.object({...stock,kind:z.literal("receipt")}).strict(),
  z.object({...stock,kind:z.literal("issue"),storey:label(),zone:label(),link:link.nullable()}).strict(),
  z.object({...stock,kind:z.literal("count")}).strict(),
  z.object({...meta,kind:z.literal("payment"),orderId:uuid,amount:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict(),
]);
const revisions={revision,bookRevision:revision};
const command=z.discriminatedUnion("action",[
  z.object({...revisions,action:z.literal("save"),id:uuid.optional(),payload}).strict(),
  z.object({...revisions,action:z.literal("approve"),id:uuid}).strict(),
  z.object({...revisions,action:z.literal("reject"),id:uuid,reason:label(1000)}).strict(),
]);
const invalid=(issue:SupplyIssue)=>badRequest(msg("coordination:estimates.invalid"),{issue});

async function readSupply(db:Db,pid:string,admin:boolean):Promise<SupplyView>{
  const [data]=await db.select({supply:supplyBooks,estimate:estimateBooks}).from(projects)
    .leftJoin(estimateBooks,eq(estimateBooks.projectId,projects.id))
    .leftJoin(supplyBooks,eq(supplyBooks.projectId,projects.id))
    .where(eq(projects.id,pid));
  return {admin,revision:data?.supply?.revision??0,bookRevision:data?.estimate?.revision??0,
    entries:data?.supply?.entries??[],book:data?.estimate?.data??{prices:[],groups:[],works:[]}};
}

const versionOf=(e:SupplyPayload)=>e.kind==="request"?e.source?.versionId:e.kind==="issue"?e.link?.versionId:null;
// An estimate editor can see the purchased quantities, but may not see the
// source BOQ, or even the model. Re-evaluate these rights on every response.
async function references(db:Db,ctx:Ctx,view:SupplyView){
  const versions=[...new Set(view.entries.map(versionOf).filter((v):v is string=>!!v))];
  const hidden=new Set<string>();
  if(!versions.length)return hidden;
  const pid=ctx.a.project.id;
  const visible=await db.select({file:files,version:fileVersions.id}).from(files)
    .innerJoin(fileVersions,eq(fileVersions.fileId,files.id))
    .where(and(eq(files.projectId,pid),isNull(files.deletedAt),inArray(fileVersions.id,versions)));
  const ids=new Set(visible.filter(r=>fileVisible(ctx,r.file)).map(r=>r.version));
  const [boq]=await db.select({readers:boqBooks.readers}).from(boqBooks).where(eq(boqBooks.projectId,pid));
  for(const e of view.entries){
    const version=versionOf(e);
    if(version&&(!ids.has(version)||(e.kind==="request"&&!view.admin&&!boq?.readers.includes(ctx.a.user.id))))hidden.add(e.id);
  }
  return hidden;
}
async function present(db:Db,ctx:Ctx,view:SupplyView):Promise<SupplyView>{
  const hidden=await references(db,ctx,view);
  if(!hidden.size)return view;
  return {...view,entries:view.entries.map((e):SupplyEntry=>!hidden.has(e.id)?e:
    e.kind==="request"?{...e,source:null}:e.kind==="issue"?{...e,link:null}:e)};
}

// Loading a large model may enqueue an index job. Do that before taking the
// project lock, then recheck both the revision and access inside the lock.
async function checkModel(deps:AppDeps,ctx:Ctx,p:SupplyPayload){
  if(p.kind==="request"&&p.source){
    const source=p.source;
    const {report,latest}=await costReport(deps,ctx,{to:source.versionId});
    const line=report.after.lines.find(l=>l.code===source.code);
    if(report.revision!==source.revision||line?.quantity!==source.quantity)throw invalid("staleSource");
    return {fileId:latest.file.id,revision:report.revision,versionId:source.versionId};
  }
  if(p.kind==="issue"&&p.link){
    const {versionId,guid}=p.link;
    const model=await ifcVersion(deps.db,ctx.a.project.id,versionId,ctx.a.user);
    const {index}=await versionModelIndex({db:deps.db,storage:deps.storage,queue:deps.jobs},model,{detail:true});
    const element=index.element(guid);
    if(!element||!index.file.ambiguousGuids||index.file.ambiguousGuids.includes(guid)||
      (element.storey?.trim()&&element.storey.trim()!==p.storey))throw invalid("model");
    return {fileId:model.file.id,revision:null,versionId};
  }
  return null;
}

export async function supplyRoutes(api:FastifyInstance,deps:AppDeps,path:string){
  const {db}=deps;
  type Project={Params:{pid:string}};
  api.get<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    const {admin}=await estimateAccess(db,ctx);
    return present(db,ctx,await readSupply(db,ctx.a.project.id,admin));
  });
  api.post<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid}=req.params;
    const input=command.parse(req.body);
    const ctx=await context(db,pid,req.user!);
    const rights=await estimateAccess(db,ctx);
    if(input.action!=="save"&&!rights.admin)throw forbidden();
    const current=await readSupply(db,pid,rights.admin);
    if(current.revision!==input.revision||current.bookRevision!==input.bookRevision)throw staleBook();
    const candidate=input.action==="save"?input.payload:input.action==="approve"?current.entries.find(e=>e.id===input.id):null;
    const model=candidate&&await checkModel(deps,ctx,candidate);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const access=await context(tx,pid,req.user!);
      const {admin}=await estimateAccess(tx,access);
      if(input.action!=="save"&&!admin)throw forbidden();
      const view=await readSupply(tx,pid,admin);
      if(view.revision!==input.revision||view.bookRevision!==input.bookRevision)throw staleBook();
      if(input.action==="save"&&input.id&&!admin&&(await references(tx,access,view)).has(input.id))throw forbidden();
      if(model){
        if(model.revision!==null){
          const config=await configuration(tx,access,model.fileId);
          if(config.revision!==model.revision)throw staleBook();
        }else{
          const {file}=await ifcVersion(tx,pid,model.versionId,req.user!);
          if(file.id!==model.fileId||!fileVisible(access,file))throw forbidden();
        }
      }
      const who={id:randomUUID(),at:new Date().toISOString(),by:req.user!.name};
      const next=changeSupply(view,input,who);
      if("error" in next)throw invalid(next.error);
      const entry=next.entries.find(e=>e.id===(input.id??who.id))!;
      if(entry.status!=="rejected"&&entry.kind==="order"&&entry.snapshot.offer?.versionId){
        await requireQuoteVersions(tx,access,[entry.snapshot.offer.versionId]);
      }
      const values={revision:next.revision,entries:next.entries};
      await tx.insert(supplyBooks).values({projectId:pid,...values}).onConflictDoUpdate({target:supplyBooks.projectId,set:values});
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"supply."+input.action,targetType:"project",targetId:pid,
        details:{revision:next.revision,bookRevision:next.bookRevision,id:entry.id,kind:entry.kind,status:entry.status}});
      return present(tx,access,next);
    });
  });
}
