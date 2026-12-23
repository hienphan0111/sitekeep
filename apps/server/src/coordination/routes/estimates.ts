import {machineAmount,sameSupplySpec} from "@sitekeep/shared";
import {siteQualityRoutes} from "./site-quality.js";
import {assertBimCondition, loadBimPolicy} from "../../cde/bim-policy.js";
import {supplyRoutes} from "./supply.js";
import {costControlRoutes,recordPriceChanges} from "./cost-control.js";
import {eq} from "drizzle-orm";
import type {FastifyInstance} from "fastify";
import {z} from "zod";
import type {EstimateBook,EstimateData} from "@sitekeep/shared";
import type {AppDeps} from "../../app/deps.js";
import type {AuthUser} from "../../core/security/access.js";
import {requireProjectAdmin} from "../../core/security/access.js";
import {badRequest,forbidden} from "../../core/platform/http.js";
import {audit} from "../../core/platform/audit.js";
import {estimateBooks,modelTimelines,projects,supplyBooks} from "../../db/schema.js";
import {msg} from "../../i18n/index.js";
import {consultCli} from "../../modules/documents/cli-access.js";
import {ifcVersion,versionModelIndex} from "../../model/service.js";
import {requireModule} from "../../projects/modules.js";
import {revision,staleBook} from "../boq.js";
import {roster} from "../design-changes.js";
import {estimateAccess,requireQuoteVersions} from "../quotation-access.js";
import {context,fileVisible} from "./coordination.js";

const id=z.string().uuid().toLowerCase();
const date=z.string().regex(/^(19|20|21)\d\d-\d\d-\d\d$/).refine(s=>{
  const ms=Date.parse(s+"T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===s;
});
const label=(limit:number)=>z.string().trim().min(1).max(limit);
const positive=z.number().finite().min(0).max(1e12);
const percent=positive.max(1000);
const row=z.number().int().min(0).max(1048576);
const kinds=["material","equipment","labor","machine"] as const;
const machine=z.object({
  cost:positive,shifts:positive.positive(),salvageThreshold:positive,salvage:percent.max(100),
  depreciation:percent,repair:percent,other:percent,fuel:z.string().max(150),fuelUnit:z.string().max(50),
  usage:positive,fuelPrice:positive,factor:positive,operators:positive,wage:positive,
}).strict();
const price=z.object({
  machine:machine.optional(),
  id,code:z.string().trim().max(100),name:label(600),kind:z.enum(kinds),unit:label(50),
  price:positive.nullable(),freight:positive,source:z.enum(["quote","norm","manual"]),
  supplier:z.string().max(250),date:z.union([date,z.literal("")]),note:z.string().max(1500),
  versionId:id.nullable(),sheet:z.string().max(150),row,
}).strict().refine(p=>p.source!=="quote"||p.versionId!==null)
  .refine(p=>!p.machine || (p.kind==="machine"&&p.unit.toLowerCase()==="ca"&&p.price!==null&&p.price===machineAmount(p.machine)));
const group=z.object({
  id,name:label(300),overhead:percent,other:percent,profit:percent,vat:percent,temporary:percent,
  reference:z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),versionId:id.nullable(),
}).strict();
const work=z.object({
  id,group:id,name:label(1000),code:label(100),unit:label(50),quantity:positive.nullable(),row,
  parts:z.array(z.object({input:id,usage:positive,factor:positive}).strict()).max(500),
  extra:z.object({material:percent,equipment:percent,labor:percent,machine:percent}).strict(),
}).strict();
const ifcClasses=z.array(label(100).regex(/^[A-Za-z][A-Za-z0-9_]*$/i)).max(16).refine(tags=>{
  const classes=new Set(tags.map(tag=>tag.toLowerCase().replace(/^ifc/,"")));
  return !classes.has("")&&classes.size===tags.length;
});
const norm=z.object({
  id,discipline:z.enum(["building","mep"]),code:work.shape.code,name:work.shape.name,unit:work.shape.unit,
  reference:z.string().trim().max(500),ifcClasses,parts:work.shape.parts.min(1),extra:work.shape.extra,
}).strict();
const estimate=z.object({revision,norms:z.array(norm).max(5000).optional(),editors:z.array(id).max(200),prices:z.array(price).max(10000),
  groups:z.array(group).max(500),works:z.array(work).max(5000)}).strict();
const timeline=z.object({revision,asOf:date,tasks:z.array(z.object({
  code:label(80),name:label(250),start:date,finish:date,actualStart:date.nullable(),actualFinish:date.nullable(),
  progress:positive.max(100),guids:z.array(z.string().max(22)).max(100000),
}).strict()).max(2000)}).strict();
const invalid=()=>badRequest(msg("coordination:estimates.invalid"));
const unitKey=(s:string)=>s.trim().toLowerCase().normalize("NFC").replace(/\s+/g," ").replace(/²/g,"2").replace(/³/g,"3");
const sourceIds=(d:EstimateData)=>new Set([...d.prices,...d.groups].flatMap(p=>p.versionId ? [p.versionId] : []));

export async function estimateRoutes(api:FastifyInstance,deps:AppDeps){
  const {db}=deps;
  const path="/projects/:pid/estimates";
  await costControlRoutes(api,deps,path,date);
  await siteQualityRoutes(api,deps);
  await supplyRoutes(api,deps,path+"/supply");
  type Project={Params:{pid:string}};
  async function access(pid:string,user:AuthUser){
    const ctx=await context(db,pid,user);
    requireModule(ctx.a,"coordination");
    return ctx;
  }
  api.get<Project>(path,async(req,reply):Promise<EstimateBook>=>{
    reply.header("Cache-Control","private, no-store");
    const {pid}=req.params;
    const ctx=await access(pid,req.user!);
    const {admin}=await estimateAccess(db,ctx);
    const [b]=await db.select().from(estimateBooks).where(eq(estimateBooks.projectId,pid));
    return {admin,revision:b?.revision ?? 0,editors:admin ? b?.editors ?? [] : [],
      members:admin ? [...(await roster(db,ctx)).values()] : [],
      ...(b?.data ?? {prices:[],groups:[],works:[]})};
  });
  api.put<Project>(path,async req=>{
    const {pid}=req.params;
    const ctx=await access(pid,req.user!);
    const input=estimate.parse(req.body);
    const {prices,groups,works}=input;
    const resources=new Set(prices.map(p=>p.id));
    const sections=new Set(groups.map(g=>g.id));
    if(resources.size!==prices.length || sections.size!==groups.length || new Set(works.map(w=>w.id)).size!==works.length ||
       works.some(w=>!sections.has(w.group)||w.parts.some(part=>!resources.has(part.input)))) throw invalid();
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const {admin}=await estimateAccess(tx,ctx);
      const [old]=await tx.select().from(estimateBooks).where(eq(estimateBooks.projectId,pid));
      if ((old?.revision ?? 0)!==input.revision) throw staleBook();
      if (!admin && input.editors.length) throw forbidden();
      const editors=admin ? input.editors : old?.editors ?? [];
      if(admin && editors.length){
        const people=await roster(tx,ctx);
        if(new Set(editors).size!==editors.length || editors.some(id=>!people.has(id))) throw invalid();
      }
      const norms=input.norms ?? old?.data.norms ?? [];
      if(new Set(norms.map(n=>n.id)).size!==norms.length ||
        norms.some(n=>n.parts.some(p=>!resources.has(p.input))))throw invalid();
      // A resource cannot silently change the unit or category of existing consumption.
      const previous=new Map(old?.data.prices.map(p=>[p.id,p]));
      const referenced=new Set<string>();
      for(const w of [...works,...norms])for(const part of w.parts)referenced.add(part.input);
      if(prices.some(p=>{
        const was=previous.get(p.id);
        return was&&referenced.has(p.id)&&(was.kind!==p.kind||unitKey(was.unit)!==unitKey(p.unit));
      }))throw invalid();
      // Never reinterpret a historical purchase in another unit or product.
      // Removing an unused price is fine. Its ID cannot be recycled later.
      const [supply]=await tx.select({entries:supplyBooks.entries}).from(supplyBooks).where(eq(supplyBooks.projectId,pid));
      if(supply){
        const byId=new Map(prices.map(p=>[p.id,p]));
        for(const entry of supply.entries){
          if(entry.kind!=="request"||entry.status!=="approved")continue;
          const next=byId.get(entry.inputId);
          if(next&&!sameSupplySpec(entry.snapshot.input,next))throw badRequest(msg("coordination:estimates.usedSupply"));
        }
      }
      const data={prices,groups,works,norms};
      const prev=old && sourceIds(old.data);
      await requireQuoteVersions(tx,ctx,[...sourceIds(data)].filter(id=>!prev?.has(id)));
      const values={revision:input.revision+1,editors,data};
      await tx.insert(estimateBooks).values({projectId:pid,...values}).onConflictDoUpdate({target:estimateBooks.projectId,set:values});
      await recordPriceChanges(tx,pid,values.revision,old?.data.prices ?? [],prices);
      await audit(tx,{projectId:pid,userId:ctx.a.user.id,action:"estimate.updated",targetType:"project",targetId:pid,
        details:{revision:values.revision,prices:prices.length,works:works.length,groups:groups.length,norms:norms.length,editors}});
      return {revision:values.revision};
    });
  });

  type Plan={Params:{pid:string;version:string}};
  const plans="/projects/:pid/timeline/:version";
  async function model({pid,version}:Plan["Params"],user:AuthUser,write=false){
    const ctx=await access(pid,user);
    if(write) requireProjectAdmin(ctx.a);
    const v=await ifcVersion(db,pid,id.parse(version),user);
    if(!fileVisible(ctx,v.file)) throw forbidden();
    return {ctx,v};
  }
  async function elements(v:Awaited<ReturnType<typeof ifcVersion>>){
    const {index}=await versionModelIndex({db,storage:deps.storage,queue:deps.jobs},v,{detail:true});
    const excluded=new Set(index.file.ambiguousGuids);
    if(!Array.isArray(index.file.ambiguousGuids)) throw invalid();
    return index.guids.filter(g=>!excluded.has(g)&&/^[0-3][0-9A-Za-z_$]{21}$/.test(g)&&!/^0+$/.test(g)).map(guid=>{
      const e=index.element(guid)!;
      return {guid,name:e.name,ifcClass:e.cls,storey:e.storey};
    });
  }
  api.get<Plan>(plans,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {ctx,v}=await model(req.params,req.user!);
    const [plan]=await db.select().from(modelTimelines).where(eq(modelTimelines.versionId,v.version.id));
    return {admin:ctx.a.isProjectAdmin,revision:plan?.revision ?? 0,asOf:plan?.asOf ?? null,tasks:plan?.tasks ?? [],elements:await elements(v)};
  });
  api.put<Plan>(plans,async req=>{
    const {ctx,v}=await model(req.params,req.user!,true);
    const {pid,version}=req.params;
    const input=timeline.parse(req.body);
    const {tasks,asOf}=input;
    const available=new Set((await elements(v)).map(e=>e.guid));
    const codes=new Set<string>();
    let count=0;
    for(const t of tasks){
      const key=t.code.normalize("NFC").toLowerCase();
      if(codes.has(key) || t.finish<t.start || (t.actualStart && t.actualStart>asOf) ||
        (t.actualFinish && (!t.actualStart || t.actualFinish<t.actualStart || t.actualFinish>asOf || t.progress!==100))) throw invalid();
      codes.add(key);
      for(const g of t.guids) if(++count>100000 || !available.delete(g)) throw invalid();
    }
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,pid)).for("update");
      const [old]=await tx.select().from(modelTimelines).where(eq(modelTimelines.versionId,version));
      if((old?.revision ?? 0)!==input.revision)throw staleBook();
      assertBimCondition(await loadBimPolicy(tx,pid),"linkedTasks",tasks.every(t=>t.guids.length>0));
      const values={tasks,asOf,revision:input.revision+1};
      await tx.insert(modelTimelines).values({versionId:version,...values}).onConflictDoUpdate({target:modelTimelines.versionId,set:values});
      await audit(tx,{projectId:pid,userId:ctx.a.user.id,action:"timeline.updated",targetType:"file_version",targetId:version,
        details:{revision:values.revision,tasks:tasks.length,assigned:count,asOf}});
      return {revision:values.revision};
    });
  });
  api.post<Plan>(plans+"/review/analyze",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {ctx,v}=await model(req.params,req.user!,true);
    if(ctx.tree.fileClass(v.file).restrictOutbound)return {state:"blocked"};
    const {provider,confirmation}=z.object({provider:z.enum(["codex","claude"]),confirmation:z.string().max(128).optional()}).strict().parse(req.body);
    const [plan]=await db.select().from(modelTimelines).where(eq(modelTimelines.versionId,v.version.id));
    if(!plan?.tasks.length)throw invalid();
    const {tasks,asOf}=plan;
    const review={tasks:tasks.length,complete:0,unmapped:0,late:0,lateStart:0,behind:0,maxDaysLate:0};
    const day=(s:string)=>Date.parse(s)/86400000;
    for(const task of tasks){
      const due=day(task.finish),start=day(task.start),now=day(asOf);
      if(!task.guids.length)review.unmapped++;
      if(task.progress===100)review.complete++;
      if(task.progress<100 && due<now){review.late++;review.maxDaysLate=Math.max(review.maxDaysLate,now-due);}
      if(!task.progress && start<now)review.lateStart++;
      if(task.progress<Math.min(100,100*(now-start+1)/(due-start+1)))review.behind++;
    }
    return consultCli(db,req,ctx.a,provider,
      "Rà soát rủi ro tiến độ từ thống kê 4D. late là việc quá hạn, lateStart là việc chưa bắt đầu sau ngày kế hoạch, behind là việc chậm so với phân bổ đều theo ngày, unmapped là việc chưa liên kết IFC. Các nhóm có thể giao nhau. Gợi ý cách kiểm tra, không suy đoán đường găng, tên hay chi phí.",
      [{id:v.version.id+"/"+plan.revision,folderId:v.file.folderId,securityClass:v.file.securityClass,
        currentVersion:v.version.version,snippet:JSON.stringify(review)}],confirmation,{task:"report",previous:[]});
  });
}
