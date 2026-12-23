import {randomUUID} from "node:crypto";
import {and,eq,inArray,isNull} from "drizzle-orm";
import type {FastifyInstance} from "fastify";
import {z} from "zod";
import {changeSite,siteAccepted,type SiteCommand,type SiteView,type SiteIssue,type SiteLink,
  type SiteReceipt,type SiteRef,type SiteEntry} from "@sitekeep/shared";
import type {AppDeps} from "../../app/deps.js";
import type {Db} from "../../db/index.js";
import {estimateBooks,files,fileVersions,modelTimelines,projectMembers,projects,siteBooks,sitePhotos,supplyBooks} from "../../db/schema.js";
import {audit} from "../../core/platform/audit.js";
import {badRequest,forbidden,notFound} from "../../core/platform/http.js";
import {viaOutsideConnection} from "../../core/security/security-classes.js";
import {requireModule} from "../../projects/modules.js";
import {msg} from "../../i18n/index.js";
import {ifcVersion,versionModelIndex} from "../../model/service.js";
import {revision,staleBook} from "../boq.js";
import {siteOverview} from "../site-overview.js";
import {roster} from "../design-changes.js";
import {estimateAccess} from "../quotation-access.js";
import {context,fileVisible,type Ctx} from "./coordination.js";

const uuid=z.string().uuid().toLowerCase();
const str=(limit=250)=>z.string().trim().max(limit);
const note=str(2000);
const meta={code:str(80),title:str(),date:str(10),note};
const photos=z.array(uuid).max(6);
const link=z.object({versionId:uuid,revision,task:str(80),guid:z.string().regex(/^(?:[0-3][0-9A-Za-z_$]{21})?$/)}).strict();
const evidence=z.object({photos,link:link.nullable()}).strict();
const check=z.object({label:str(500),result:z.enum(["pending","pass","fail","na"]),note:str(500)}).strict();
const inspection={...meta,planId:uuid,location:str(),checks:z.array(check).min(1).max(80),evidence};
const payload=z.discriminatedUnion("kind",[
  z.object({...meta,kind:z.literal("itp"),activity:str(500),standard:str(500),point:z.enum(["hold","witness","review"]),
    criteria:z.array(str(500)).min(1).max(80)}).strict(),
  z.object({...inspection,kind:z.literal("ir")}).strict(),
  z.object({...inspection,kind:z.literal("mir"),supplier:str(),material:str(),batch:str(),receiptId:uuid.nullable()}).strict(),
  z.object({...meta,kind:z.literal("ncr"),inspectionId:uuid.nullable(),location:str(),evidence,
    assigneeId:uuid,priority:z.enum(["normal","high","critical"]),due:str(10)}).strict(),
]);
const attachment=z.object({id:uuid,dataUrl:z.string().max(2800000)}).strict();
const base={revision,attachments:z.array(attachment).max(6).optional()};
const command=z.discriminatedUnion("action",[
  z.object({...base,action:z.literal("save"),id:uuid.optional(),payload}).strict(),
  z.object({...base,action:z.literal("remedy"),id:uuid,photos,note}).strict(),
  z.object({revision,action:z.literal("submit"),id:uuid}).strict(),
  z.object({revision,action:z.literal("approve"),id:uuid,note}).strict(),
  z.object({revision,action:z.literal("return"),id:uuid,note}).strict(),
  z.object({revision,action:z.literal("close"),id:uuid,note}).strict(),
  z.object({revision,action:z.literal("reopen"),id:uuid,note}).strict(),
]);
const permissions=z.object({revision,editors:z.array(uuid).max(200)}).strict();
const invalid=(issue:SiteIssue)=>badRequest(msg("coordination:estimates.invalid"),{issue});

async function readSite(db:Db,ctx:Ctx):Promise<SiteView>{
  requireModule(ctx.a,"coordination");
  if(viaOutsideConnection(ctx.a))throw forbidden();
  const {project:{id:pid},user:{id:userId},isProjectAdmin:admin}=ctx.a;
  const [book]=await db.select().from(siteBooks).where(eq(siteBooks.projectId,pid));
  if(!admin&&!book?.editors.includes(userId))throw forbidden();
  const [cost]=await db.select({editors:estimateBooks.editors}).from(estimateBooks).where(eq(estimateBooks.projectId,pid));
  const people=await roster(db,ctx);
  const candidates=[...people.values()].map(({id,name})=>({id,name}));
  const admins=await db.select({id:projectMembers.userId}).from(projectMembers)
    .where(and(eq(projectMembers.projectId,pid),eq(projectMembers.isProjectAdmin,true)));
  const editors=(book?.editors??[]).filter(id=>people.has(id));
  const allowed=new Set([...editors,...admins.map(a=>a.id),userId]);
  return {revision:book?.revision??0,entries:book?.entries??[],editors,userId,editor:true,admin,
    costAccess:admin||!!cost?.editors.includes(userId),members:candidates.filter(m=>allowed.has(m.id)),...(admin?{candidates}:{})};
}

async function present(db:Db,ctx:Ctx,v:SiteView):Promise<SiteView>{
  const versions=[...new Set(v.entries.flatMap(e=>e.kind!=="itp"&&e.evidence.link?[e.evidence.link.versionId]:[]))];
  const rows=versions.length?await db.select({file:files,version:fileVersions.id}).from(files)
    .innerJoin(fileVersions,eq(fileVersions.fileId,files.id))
    .where(and(eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt),inArray(fileVersions.id,versions))):[];
  const visible=new Set(rows.filter(r=>fileVisible(ctx,r.file)).map(r=>r.version));
  return {...v,entries:v.entries.map((item):SiteEntry=>{
    if(item.kind==="itp")return item;
    const e=item.kind==="mir"&&!v.costAccess?{...item,receiptId:null}:item;
    return e.evidence.link&&!visible.has(e.evidence.link.versionId)?{...e,evidence:{...e.evidence,link:null}}:e;
  })};
}

async function receipts(db:Db,pid:string):Promise<SiteReceipt[]>{
  const [supply]=await db.select().from(supplyBooks).where(eq(supplyBooks.projectId,pid));
  const entries=supply?.entries??[];
  const orders=new Map(entries.filter(e=>e.kind==="order"&&e.status==="approved").map(e=>[e.id,e]));
  return entries.flatMap(e=>{
    if(e.kind!=="receipt"||e.status!=="approved")return [];
    const order=orders.get(e.orderId);
    return order?.kind==="order"?[{id:e.id,code:e.code,date:e.date,quantity:e.quantity,warehouse:e.warehouse,
      material:e.snapshot.input.name,unit:e.snapshot.input.unit,supplier:order.supplier}]:[];
  });
}

async function checkElement(deps:AppDeps,ctx:Ctx,l:SiteLink){
  const model=await ifcVersion(deps.db,ctx.a.project.id,l.versionId,ctx.a.user);
  if(!fileVisible(ctx,model.file))throw forbidden();
  if(!l.guid)return;
  const {index}=await versionModelIndex({db:deps.db,storage:deps.storage,queue:deps.jobs},model,{detail:true});
  if(!index.element(l.guid)||!index.file.ambiguousGuids||index.file.ambiguousGuids.includes(l.guid))throw invalid("model");
}

async function checkLink(db:Db,ctx:Ctx,l:SiteLink){
  const {file}=await ifcVersion(db,ctx.a.project.id,l.versionId,ctx.a.user);
  if(!fileVisible(ctx,file))throw forbidden();
  if(!l.task)return;
  const [plan]=await db.select().from(modelTimelines).where(eq(modelTimelines.versionId,l.versionId));
  if(!plan||l.revision!==plan.revision)throw invalid("stale");
  const task=plan.tasks.find(t=>t.code===l.task);
  if(!task||(l.guid&&!task.guids.includes(l.guid)))throw invalid("model");
}

async function storePhotos(db:Db,pid:string,cmd:SiteCommand,attachments:z.infer<typeof attachment>[]){
  const ids=cmd.action==="remedy"?cmd.photos:cmd.action==="save"&&cmd.payload.kind!=="itp"?cmd.payload.evidence.photos:[];
  if(!ids.length&&!attachments.length)return;
  const uploaded=new Set<string>();
  for(const {id,dataUrl} of attachments){
    const prefix="data:image/jpeg;base64,";
    if(!ids.includes(id)||uploaded.has(id)||!dataUrl.startsWith(prefix))throw invalid("photo");
    const data=dataUrl.slice(prefix.length);
    const bytes=Buffer.from(data,"base64");
    if(bytes.length<64||bytes.length>2*1024*1024||bytes.toString("base64")!==data||
      bytes.readUInt16BE()!==0xffd8||bytes[2]!==255||bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw invalid("photo");
    const added=await db.insert(sitePhotos).values({id,projectId:pid,data}).onConflictDoNothing().returning({id:sitePhotos.id});
    if(!added.length)throw invalid("photo");
    uploaded.add(id);
  }
  const found=await db.select({id:sitePhotos.id}).from(sitePhotos)
    .where(and(eq(sitePhotos.projectId,pid),inArray(sitePhotos.id,ids)));
  if(found.length!==ids.length)throw invalid("photo");
}

// Removed draft images can be discarded only if no record or signed-off history still uses them.
async function prunePhotos(db:Db,pid:string,before:SiteEntry,after:SiteEntry[]){
  if(before.kind==="itp"||!before.evidence.photos.length)return;
  const removed=new Set(before.evidence.photos);
  for(const e of after){
    if(e.kind!=="itp")for(const id of e.evidence.photos)removed.delete(id);
    for(const event of e.history)for(const id of event.photos)removed.delete(id);
    if(!removed.size)return;
  }
  await db.delete(sitePhotos).where(and(eq(sitePhotos.projectId,pid),inArray(sitePhotos.id,[...removed])));
}

export async function siteQualityRoutes(api:FastifyInstance,deps:AppDeps){
  const {db}=deps;
  const path="/projects/:pid/site-quality";
  type Project={Params:{pid:string}};
  api.get<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    return present(db,ctx,await readSite(db,ctx));
  });
  api.get<Project>(path+"/overview",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    return siteOverview(db,await context(db,req.params.pid,req.user!));
  });
  api.get<Project>(path+"/receipts",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    if(!(await readSite(db,ctx)).costAccess)throw forbidden();
    return receipts(db,req.params.pid);
  });
  api.get<Project>("/projects/:pid/estimates/site-inspections",async(req,reply):Promise<SiteRef[]>=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    const {admin}=await estimateAccess(db,ctx);
    const [book]=await db.select().from(siteBooks).where(eq(siteBooks.projectId,req.params.pid));
    if(!book||(!admin&&!book.editors.includes(req.user!.id)))return [];
    return book.entries.flatMap(e=>(e.kind==="ir"||e.kind==="mir")&&e.status==="approved"?
      [{id:e.id,code:e.code,date:e.date,title:e.title,kind:e.kind,accepted:siteAccepted(book.entries,e.id)}]:[]);
  });
  api.get<{Params:{pid:string;photoId:string}}>(path+"/photos/:photoId",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store").header("X-Content-Type-Options","nosniff");
    const {pid,photoId}=req.params;
    await readSite(db,await context(db,pid,req.user!));
    const [row]=await db.select().from(sitePhotos).where(and(eq(sitePhotos.projectId,pid),eq(sitePhotos.id,uuid.parse(photoId))));
    if(!row)throw notFound();
    return reply.type("image/jpeg").send(Buffer.from(row.data,"base64"));
  });
  api.put<Project>(path+"/editors",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid}=req.params;
    const input=permissions.parse(req.body);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const ctx=await context(tx,pid,req.user!);
      const view=await readSite(tx,ctx);
      if(!view.admin)throw forbidden();
      if(view.revision!==input.revision)throw staleBook();
      const editors=[...new Set(input.editors)];
      if(editors.some(id=>!view.candidates?.some(c=>c.id===id)))throw invalid("assignee");
      const values={editors,revision:view.revision+1};
      await tx.insert(siteBooks).values({projectId:pid,entries:[],...values}).onConflictDoUpdate({target:siteBooks.projectId,set:values});
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"site.editors",targetType:"project",targetId:pid,details:values});
      return present(tx,ctx,await readSite(tx,ctx));
    });
  });
  api.post<Project>(path,{bodyLimit:18*1024*1024},async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid}=req.params;
    const input=command.parse(req.body);
    const ctx=await context(db,pid,req.user!);
    const initial=await readSite(db,ctx);
    if(initial.revision!==input.revision)throw staleBook();
    // Index creation can enqueue work. Keep that outside the project lock.
    const candidate=input.action==="save"?input.payload:input.action==="submit"||input.action==="approve"?
      initial.entries.find(e=>e.id===input.id):null;
    const source=candidate&&candidate.kind!=="itp"?candidate.evidence.link:null;
    if(source)await checkElement(deps,ctx,source);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const access=await context(tx,pid,req.user!);
      const view=await readSite(tx,access);
      if(view.revision!==input.revision)throw staleBook();
      const who={id:randomUUID(),at:new Date().toISOString(),by:req.user!.name};
      const next=changeSite(view,input,who);
      if("error" in next)throw next.error==="permission"?forbidden():invalid(next.error);
      if(input.action==="save"&&input.id){
        // Saving a partially redacted form must never silently erase a private link.
        const prev=view.entries.find(e=>e.id===input.id)!;
        if(prev.kind==="mir"&&prev.receiptId&&!view.costAccess)throw forbidden();
        if(prev.kind!=="itp"&&prev.evidence.link){
          const filtered=await present(tx,access,{...view,entries:[prev]});
          const p=filtered.entries[0]!;
          if(p.kind!=="itp"&&!p.evidence.link&&(!view.admin||!source))throw forbidden();
        }
      }
      if(source)await checkLink(tx,access,source);
      const entry=next.entries.at(-1)!;
      if(candidate&&entry.kind==="mir"&&entry.receiptId){
        if(!view.costAccess)throw forbidden();
        const r=(await receipts(tx,pid)).find(r=>r.id===entry.receiptId);
        if(!r||entry.date<r.date||entry.material!==r.material||entry.supplier!==r.supplier)throw invalid("receipt");
      }
      await storePhotos(tx,pid,input,"attachments" in input?input.attachments??[]:[]);
      if(input.action==="save"&&input.id){
        await prunePhotos(tx,pid,view.entries.find(e=>e.id===input.id)!,next.entries);
      }
      const values={entries:next.entries,revision:next.revision};
      await tx.insert(siteBooks).values({projectId:pid,editors:[],...values}).onConflictDoUpdate({target:siteBooks.projectId,set:values});
      await audit(tx,{projectId:pid,userId:req.user!.id,action:"site."+input.action,targetType:"project",targetId:pid,
        details:{revision:next.revision,id:entry.id,kind:entry.kind,status:entry.status}});
      return present(tx,access,next);
    });
  });
}
