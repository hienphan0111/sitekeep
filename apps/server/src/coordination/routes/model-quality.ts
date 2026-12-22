import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../../app/deps.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/platform/http.js";
import { fileVersions, files, qualityPolicies } from "../../db/schema.js";
import { msg, requestLanguage } from "../../i18n/index.js";
import { requireModule } from "../../projects/modules.js";
import { qualityPolicy, qualityReport } from "../quality.js";
import { isIfc } from "../service.js";
import { context, fileVisible } from "./coordination.js";

const reference = z.number().finite().min(-1e8).max(1e8);
const policy = z.object({
  revision:z.number().int().min(0).max(2147483646),
  rules:z.object({
    minimum:z.number().int().min(0).max(100),
    requirements:z.array(z.string().trim().max(180).regex(/^(?:\*|IFC[A-Z0-9]+):[^.:\r\n]+\.[^:\r\n]+$/i)).max(60),
    classification:z.boolean(),
    origin:z.array(reference).length(3).nullable(),
    angle:z.number().finite().min(-360).max(360).nullable(),
    toleranceMm:z.number().finite().min(0).max(10000),
    elevations:z.array(reference).max(200),
    grids:z.array(z.string().trim().min(1).max(60)).max(200),
  }).strict().refine(r=>[r.requirements,r.elevations,r.grids].every(a=>new Set<unknown>(a).size===a.length)),
});

export async function modelQualityRoutes(api: FastifyInstance,{db,jobs}: AppDeps) {
  type Project = { Params:{ pid:string } };
  const path = "/projects/:pid/model-quality";
  api.get<Project>(path,async req=>{
    const {a} = await context(db,req.params.pid,req.user!);
    return { ...await qualityPolicy(db,a.project.id), canEdit:a.isProjectAdmin };
  });
  api.put<Project>(path,async req=>{
    const {a} = await context(db,req.params.pid,req.user!);
    if (!a.isProjectAdmin) throw forbidden();
    const { rules, revision } = policy.parse(req.body);
    const projectId = a.project.id;
    const values = { rules, revision:revision+1 };
    const [saved] = revision===0
      ? await db.insert(qualityPolicies).values({projectId,...values}).onConflictDoNothing().returning()
      : await db.update(qualityPolicies).set(values).where(and(eq(qualityPolicies.projectId,projectId),eq(qualityPolicies.revision,revision))).returning();
    if (!saved) throw conflict(msg("coordination:errors.qualityStale"));
    await audit(db,{projectId,userId:a.user.id,action:"ifc.qualityPolicy",targetType:"project",targetId:projectId,
      details:{revision:saved.revision,minimum:rules.minimum}});
    return { ...values, canEdit:true };
  });
  api.post<{Params:{pid:string;vid:string}}>(path+"/:vid",async (req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx = await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    const projectId = ctx.a.project.id;
    const versionId = z.string().uuid().parse(req.params.vid);
    const [row] = await db.select().from(fileVersions).innerJoin(files,eq(files.id,fileVersions.fileId))
      .where(and(eq(files.projectId,projectId),isNull(files.deletedAt),eq(fileVersions.id,versionId)));
    if (!row || !fileVisible(ctx,row.files)) throw notFound(msg("coordination:entities.file"));
    const name = row.files.name;
    if (!isIfc(name)) throw badRequest(msg("coordination:errors.notIfcFile",{name}));
    const { rules } = await qualityPolicy(db,projectId);
    try { return await qualityReport({db,jobs,lang:requestLanguage(req)},ctx.tree,row,rules); }
    catch { throw badRequest(msg("coordination:errors.qualityFailed",{name})); }
  });
}
