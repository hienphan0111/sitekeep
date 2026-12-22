import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { IFC_DISCIPLINES, type DesignAction, type DesignChangeOptions, type DesignProposal,
  type DesignStatus, type DesignVerification } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { audit } from "../../core/platform/audit.js";
import { conflict, badRequest, forbidden } from "../../core/platform/http.js";
import { requireProjectAdmin } from "../../core/security/access.js";
import { designChanges, designPolicies, projects } from "../../db/schema.js";
import { impactPair } from "../../doccompare/routes/impact.js";
import { msg } from "../../i18n/index.js";
import { ifcVersion } from "../../model/service.js";
import { modelImpact } from "../../model/impact.js";
import { requireModule } from "../../projects/modules.js";
import { checkDesignTargets } from "../change-verification.js";
import { actions, detail, drawingOptions, ensureReaders, fileIds, linkedFiles, member, readChange,
  recordEvent, related, roster, stale, summary, type Change } from "../design-changes.js";
import { context, type Ctx } from "./coordination.js";

const uuid=z.string().uuid();
const revision=z.number().int().min(0).max(2147483646);
const unique=(values:string[])=>new Set(values).size===values.length;
const text=z.string().trim().min(1).max(2000);
const policy=z.object({revision,approverIds:z.array(uuid).min(1).max(5).refine(unique)}).strict();
const proposal=z.object({
  revision,from:uuid,to:uuid,title:text.max(200),justification:text,impact:text,
  disciplines:z.array(z.enum(IFC_DISCIPLINES)).min(1).max(IFC_DISCIPLINES.length).refine(unique),
  drawingVersionIds:z.array(uuid).max(30).refine(unique),ownerId:uuid,dueDate:z.iso.date(),
  costVnd:z.number().int().min(-1e15).max(1e15).nullable(),days:z.number().int().min(-36500).max(36500).nullable(),
  guids:z.array(z.string().regex(/^[0-3][0-9A-Za-z_$]{21}$/)).min(1).max(200).refine(unique),
}).strict();
const decision=z.object({
  revision,action:z.enum(["approve","reject","withdraw","verify","close"]),note:text,versionId:uuid.optional(),
}).strict().refine(v=>(v.action==="verify")===!!v.versionId);

function authorize(row:Change,ctx:Ctx,current:number,input:z.infer<typeof decision>) {
  if (row.revision!==input.revision) throw stale();
  const {action}=input;
  const checking=action==="close" || action==="verify";
  if (row.status!==(checking ? "approved" : "review")) throw conflict(msg("coordination:design.phase"));
  if (actions(row,ctx,current).includes(action)) return;
  if (action==="close" && (ctx.a.isProjectAdmin || ctx.a.user.id===row.proposal.approvers.at(-1)?.id) ||
      action==="verify" && (ctx.a.isProjectAdmin || ctx.a.user.id===row.proposal.owner.id))
    throw conflict(msg("coordination:design.phase"));
  throw forbidden();
}

function advance(row:Change,action:DesignAction):{step:number;status:DesignStatus} {
  const {step}=row;
  switch (action) {
    case "approve": return step+1<row.proposal.approvers.length ? {status:"review",step:step+1} : {status:"approved",step};
    case "reject": return {status:"rejected",step};
    case "withdraw": return {status:"withdrawn",step};
    case "verify": return {status:"approved",step};
    case "close": return {status:"closed",step};
  }
}

export async function designChangeRoutes(api:FastifyInstance,deps:AppDeps) {
  const {db}=deps;
  const path="/projects/:pid/design-changes";
  type Project={Params:{pid:string}};
  type Item={Params:{pid:string;id:string}};

  api.get<Project>(path+"/options",async(req,reply):Promise<DesignChangeOptions>=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    const {versionId,register}=z.object({versionId:uuid.optional(),register:z.literal("1").optional()}).parse(req.query);
    if (versionId) {
      const {file,version}=await ifcVersion(db,ctx.a.project.id,versionId,ctx.a.user);
      if (!ctx.a.isProjectAdmin && !ctx.tree.permission(ctx.a.principal,file.folderId).canUpload) throw forbidden();
      if (file.currentVersion!==version.version) throw stale();
    }
    const [config]=await db.select().from(designPolicies).where(eq(designPolicies.projectId,ctx.a.project.id));
    const people=await roster(db,ctx);
    const ids=config?.approverIds ?? [];
    return {userId:ctx.a.user.id,admin:ctx.a.isProjectAdmin,revision:config?.revision ?? 0,
      members:[...people.values()],approvers:ids.every(id=>people.has(id)) ? ids.map(id=>member(people,id)) : [],
      drawings:register ? [] : await drawingOptions(db,ctx)};
  });

  api.put<Project>(path+"/policy",async req=>{
    const ctx=await context(db,req.params.pid,req.user!);
    requireProjectAdmin(ctx.a);
    requireModule(ctx.a,"coordination");
    const projectId=ctx.a.project.id;
    const {revision,approverIds}=policy.parse(req.body);
    return db.transaction(async tx=>{
      await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
      const [config]=await tx.select().from(designPolicies).where(eq(designPolicies.projectId,projectId)).for("update");
      if ((config?.revision ?? 0)!==revision) throw stale();
      const people=await roster(tx,ctx);
      for (const id of approverIds) member(people,id);
      const values={revision:revision+1,approverIds};
      await tx.insert(designPolicies).values({projectId,...values}).onConflictDoUpdate({target:designPolicies.projectId,set:values});
      await audit(tx,{projectId,userId:ctx.a.user.id,action:"ifc.design.policy",targetType:"project",targetId:projectId,details:values});
      return values;
    });
  });

  api.get<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    const rows=await db.select().from(designChanges).where(eq(designChanges.projectId,ctx.a.project.id))
      .orderBy(desc(designChanges.number));
    const mine=rows.filter(r=>related(r,ctx));
    if (!mine.length) return [];
    const visible=await linkedFiles(db,ctx,mine.flatMap(fileIds));
    return mine.filter(r=>fileIds(r).every(id=>visible.has(id))).map(r=>summary(r,visible.get(r.fileId)!));
  });

  api.get<Item>(path+"/:id",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    const {row,file}=await readChange(db,ctx,uuid.parse(req.params.id));
    return detail(db,ctx,row,file);
  });

  api.post<Project>(path,async req=>{
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    const {revision,ownerId,guids,drawingVersionIds,...fields}=proposal.parse(req.body);
    const projectId=ctx.a.project.id;
    const {pair}=await impactPair(deps,projectId,fields,ctx.a.user);
    const source=pair.b.file;
    if (!ctx.a.isProjectAdmin && !ctx.tree.permission(ctx.a.principal,source.folderId).canUpload) throw forbidden();
    const wanted=new Set(guids);
    const targets=modelImpact(pair).rows.filter(r=>wanted.has(r.guid) && !r.ambiguous)
      .map(({guid,kind,name,ifcClass,storey,discipline,geometry,placement,properties})=>
        ({guid,kind,name,ifcClass,storey,discipline,geometry,placement,properties}));
    if (targets.length!==guids.length) throw badRequest(msg("coordination:design.targets"));
    return db.transaction(async tx=>{
      const [config]=await tx.select().from(designPolicies).where(eq(designPolicies.projectId,projectId)).for("update");
      if (!config) throw badRequest(msg("coordination:design.policy"));
      if (config.revision!==revision) throw stale();
      if (config.approverIds.includes(ctx.a.user.id)) throw badRequest(msg("coordination:design.self"));
      const people=await roster(tx,ctx);
      const owner=member(people,ownerId);
      const creator=member(people,ctx.a.user.id);
      const approvers=config.approverIds.map(id=>member(people,id));
      const drawings=await drawingOptions(tx,ctx,drawingVersionIds);
      const docs=await linkedFiles(tx,ctx,[source.id,...drawings.map(d=>d.fileId)],true);
      const file=docs.get(source.id);
      if (!file || file.currentVersion!==pair.b.version.version || file.folderId!==source.folderId ||
          file.name!==source.name || drawings.some(d=>docs.get(d.fileId)?.currentVersion!==d.version)) throw stale();
      await ensureReaders(tx,ctx,[ownerId,...config.approverIds],docs);
      const snapshot:DesignProposal={...fields,creator,owner,targets,approvers,drawings,policyRevision:revision,
        fileName:file.name,fromVersion:pair.a.version.version,toVersion:pair.b.version.version};
      const number=config.lastNumber+1;
      await tx.update(designPolicies).set({lastNumber:number}).where(eq(designPolicies.projectId,projectId));
      const [row]=await tx.insert(designChanges).values({projectId,fileId:file.id,number,proposal:snapshot}).returning();
      await recordEvent(tx,row!,{at:new Date().toISOString(),action:"submitted",actor:creator,note:"",step:0,verification:null});
      return detail(tx,ctx,row!,file);
    });
  });

  api.post<Item>(path+"/:id/action",async req=>{
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    const id=uuid.parse(req.params.id);
    const input=decision.parse(req.body);
    let check:DesignVerification|null=null;
    if (input.action==="verify") {
      // Indexing can enqueue work. Keep it outside the transaction, then check both revisions under lock.
      const {row,file}=await readChange(db,ctx,id);
      authorize(row,ctx,file.currentVersion,input);
      const {pair}=await impactPair(deps,ctx.a.project.id,{from:row.proposal.to,to:input.versionId},ctx.a.user);
      if (pair.b.version.version!==file.currentVersion) throw stale();
      check={versionId:pair.b.version.id,version:pair.b.version.version,results:checkDesignTargets(pair,row.proposal.targets)};
    }
    return db.transaction(async tx=>{
      const {row,file}=await readChange(tx,ctx,id,true);
      authorize(row,ctx,file.currentVersion,input);
      if (check && check.version!==file.currentVersion) throw stale();
      const actor=member(await roster(tx,ctx),ctx.a.user.id);
      const {action,note}=input;
      const [updated]=await tx.update(designChanges).set({...advance(row,action),
        verification:check ?? row.verification,revision:row.revision+1})
        .where(and(eq(designChanges.id,id),eq(designChanges.revision,input.revision))).returning();
      if (!updated) throw stale();
      await recordEvent(tx,updated,{at:new Date().toISOString(),actor,action,note,step:row.step,verification:check});
      return detail(tx,ctx,updated,file);
    });
  });
}
