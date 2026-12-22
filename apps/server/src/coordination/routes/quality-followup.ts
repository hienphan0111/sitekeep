import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { QualityHistory } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/platform/http.js";
import { files, fileVersions, qualityRuns, qualityTracks, users } from "../../db/schema.js";
import { msg } from "../../i18n/index.js";
import { consultCli } from "../../modules/documents/cli-access.js";
import { projectCompanyIds } from "../../projects/companies.js";
import { projectModules, requireModule } from "../../projects/modules.js";
import { qualityPolicy } from "../quality.js";
import { assignFindings, qualityAssignee, ruleKey, saveQuality } from "../quality-followup.js";
import { isIfc } from "../service.js";
import { context, fileVisible, type Ctx } from "./coordination.js";

const responsible = z.object({ assigneeUserId:z.string().uuid(), priority:z.enum(["low","normal","high","critical"]) });
const follow = z.object({ companyId:z.string().uuid().nullable(), watching:z.boolean(),
  assignment:responsible.extend({days:z.number().int().min(1).max(365)}).nullable() }).refine(v=>v.watching || !v.assignment);

export async function qualityFollowupRoutes(api:FastifyInstance, deps:AppDeps) {
  const { db,jobs } = deps;
  const path = "/projects/:pid/model-quality";
  const action = path+"/runs/:rid";
  type Params = {pid:string;rid:string};

  async function read(ctx:Ctx, rid:string) {
    requireModule(ctx.a,"coordination");
    const [row] = await db.select({file:files,run:qualityRuns}).from(qualityRuns).innerJoin(files,eq(files.id,qualityRuns.fileId))
      .where(and(eq(qualityRuns.id,z.string().uuid().parse(rid)),eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt)));
    if (!row || !fileVisible(ctx,row.file)) throw notFound(msg("coordination:entities.file"));
    const {revision} = await qualityPolicy(db,ctx.a.project.id);
    if (row.run.ruleKey!==await ruleKey(db,ctx,row.file.folderId,revision)) throw conflict(msg("coordination:errors.qualityStale"));
    return row;
  }

  api.get<{Params:{pid:string}}>(path+"/history",async req=>{
    const ctx = await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    const rows = await db.select({file:files,version:qualityRuns.version,versionId:qualityRuns.versionId,
      revision:qualityRuns.revision,companyId:qualityRuns.companyId,score:qualityRuns.score,count:qualityRuns.count,
      automatic:qualityRuns.automatic,createdAt:qualityRuns.createdAt,
      base:sql<number|null>`(${qualityRuns.comparison}->>'base')::int`,
      fixed:sql<number>`coalesce(jsonb_array_length(${qualityRuns.comparison}->'fixed'),0)`,
      uncertain:sql<number>`coalesce(jsonb_array_length(${qualityRuns.comparison}->'uncertain'),0)`,
      added:sql<number>`coalesce((${qualityRuns.comparison}->>'added')::int,0)`,
      remaining:sql<number>`coalesce((${qualityRuns.comparison}->>'remaining')::int,0)`,
      incomplete:sql<boolean>`coalesce((${qualityRuns.comparison}->>'incomplete')::boolean,false)`,
    }).from(qualityRuns).innerJoin(files,eq(files.id,qualityRuns.fileId))
      .where(and(eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt)))
      .orderBy(desc(qualityRuns.createdAt)).limit(200);
    return rows.filter(row=>fileVisible(ctx,row.file)).map(({file,createdAt,...row}):QualityHistory=>({
      ...row,fileId:file.id,fileName:file.name,createdAt:createdAt.toISOString(),current:file.currentVersion===row.version,
    }));
  });

  api.put<{Params:Params}>(action+"/track",async req=>{
    const ctx = await context(db,req.params.pid,req.user!);
    if (!ctx.a.isProjectAdmin) throw forbidden();
    const {run,file} = await read(ctx,req.params.rid);
    const values = follow.parse(req.body);
    const projectId = ctx.a.project.id;
    if (values.companyId && !(await projectCompanyIds(db,projectId)).has(values.companyId))
      throw badRequest(msg("projects:errors.companyNotInProject"));
    if (values.assignment) await qualityAssignee(db,ctx,values.assignment.assigneeUserId);
    const patch = { ...values, ownerId:ctx.a.user.id, ruleKey:run.ruleKey, fromVersion:run.version };
    await db.transaction(async tx=>{
      const [current] = await tx.select().from(files).where(eq(files.id,file.id)).for("update");
      if (!current || current.deletedAt || current.currentVersion!==run.version) throw conflict(msg("coordination:errors.qualityStale"));
      await tx.insert(qualityTracks).values({fileId:file.id,...patch}).onConflictDoUpdate({target:qualityTracks.fileId,set:patch});
      await tx.update(qualityRuns).set({ companyId:values.companyId }).where(eq(qualityRuns.id,run.id));
    });
    await audit(db,{projectId,userId:ctx.a.user.id,action:"ifc.qualityTrack",targetType:"file",targetId:file.id,details:patch});
    return { ok:true };
  });

  api.post<{Params:Params}>(action+"/assign",async req=>{
    const ctx = await context(db,req.params.pid,req.user!);
    const {run} = await read(ctx,req.params.rid);
    const { indices,...assignment } = responsible.extend({ dueDate:z.iso.date(),
      indices:z.array(z.number().int().min(0).max(499)).min(1).max(50) }).parse(req.body);
    return assignFindings(db,ctx,run,indices,assignment);
  });

  api.post<{Params:Params & {index:string}}>(action+"/findings/:index/analyze",async (req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx = await context(db,req.params.pid,req.user!);
    const {file,run} = await read(ctx,req.params.rid);
    const item = run.findings[z.coerce.number().int().nonnegative().parse(req.params.index)];
    if (!item) throw notFound(msg("coordination:entities.file"));
    const {provider,confirmation} = z.object({provider:z.enum(["codex","claude"]),confirmation:z.string().max(128).optional()}).parse(req.body);
    const question = "Đề xuất cách khắc phục phát hiện chất lượng IFC trong Revit. Nêu các giả thuyết, thao tác cụ thể và bước xác minh trên bản IFC xuất lại. Không tự suy đoán giá trị BEP.";
    const snippet = JSON.stringify({check:item.code,ifcClass:item.kind,detail:item.detail.slice(0,240),version:run.version});
    return consultCli(db,req,ctx.a,provider,question,[{id:run.id+"/"+item.key,folderId:file.folderId,
      securityClass:file.securityClass,currentVersion:run.version,snippet}],confirmation,{task:"report",previous:[]});
  });

  jobs.onIndexSaved(async versionId=>{
    const [watch] = await db.select({ fileId:qualityTracks.fileId }).from(qualityTracks)
      .innerJoin(fileVersions,eq(fileVersions.fileId,qualityTracks.fileId))
      .where(and(eq(fileVersions.id,versionId),eq(qualityTracks.watching,true)));
    if (watch) await jobs.enqueue("nni_quality_recheck",{versionId});
  });
  jobs.register("nni_quality_recheck",async job=>{
    const versionId = String(job.payload.versionId);
    const [source] = await db.select().from(fileVersions).innerJoin(files,eq(files.id,fileVersions.fileId))
      .where(and(eq(fileVersions.id,versionId),eq(fileVersions.version,files.currentVersion),isNull(files.deletedAt)));
    if (!source || !isIfc(source.files.name)) return;
    const [track] = await db.select().from(qualityTracks).where(eq(qualityTracks.fileId,source.files.id));
    if (!track?.watching || !track.ownerId || track.fromVersion>=source.file_versions.version) return;
    const [owner] = await db.select({id:users.id,name:users.name,email:users.email,isAdmin:users.isAdmin,companyId:users.companyId})
      .from(users).where(and(eq(users.id,track.ownerId),eq(users.disabled,false)));
    if (!owner) return;
    const ctx = await context(db,source.files.projectId,owner).catch(()=>null);
    if (!ctx?.a.isProjectAdmin || !projectModules(ctx.a.project).coordination || !fileVisible(ctx,source.files)) return;
    const {run,tracking} = await saveQuality(deps,ctx,source,true,"vi");
    const order = tracking?.assignment;
    if (!order || tracking.ruleKey!==run.ruleKey || tracking.fromVersion>=run.version || !run.findings.length) return;
    const deadline = new Date();
    deadline.setDate(deadline.getDate()+order.days);
    const dueDate = deadline.toLocaleDateString("sv-SE");
    await assignFindings(db,ctx,run,run.findings.map((_,i)=>i),{
      priority:order.priority,assigneeUserId:order.assigneeUserId,dueDate,
    },true);
  });
}
