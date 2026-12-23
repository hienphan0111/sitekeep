import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  BIM_KINDS, BIM_RULE_KEYS, BIM_STAGES, can, menuLevel, validateBimPolicy, validateBimRules,
  type BimDocumentDto, type BimDraftInput, type BimRegisterDto,
} from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import { projectArchivedError, projectClosedError } from "../closeout/closed.js";
import { audit } from "../core/platform/audit.js";
import { HttpError, badRequest, conflict, forbidden, notFound } from "../core/platform/http.js";
import { viaOutsideConnection } from "../core/security/security-classes.js";
import { loadSheetSettings } from "../sheets/service.js";
import { searchOcrEnabled } from "../previews/search-ocr.js";
import { extractBimSections, BIM_IMPORT_MAX_BYTES } from "./bim-extract.js";
import { analyzeBim } from "./bim-assist.js";
import { loadBimCompliance } from "./bim-compliance.js";
import { aiInstalled } from "../ai/provider.js";
import { getAiMode, getProjectAiPolicy } from "../ai/settings.js";
import { loadPrivacyState } from "../privacy/settings.js";
import { FolderTree, isUuid, projectAccess, requireProjectAdmin, type AuthUser, type ProjectAccess } from "../core/security/access.js";
import type { Db } from "../db/index.js";
import { bimDocuments as docs, projectAiSettings, projects } from "../db/schema.js";
import { msg } from "../i18n/index.js";

type Row = typeof docs.$inferSelect;
type Scope = { access: ProjectAccess; canCreate: boolean };
const sectionId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const revision = z.number().int().min(0).max(2147483646);
const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\0]+$/);
const draftSchema = z.strictObject({
  id: z.uuid().nullable(), revision, kind: z.enum(BIM_KINDS), title: text(200),
  sections: z.array(z.strictObject({
    id: sectionId, title: text(160), body: z.string().max(20000).regex(/^[^\0]*$/),
  })).min(1).max(40),
  rules: z.array(z.strictObject({
    sectionId, stage: z.enum(BIM_STAGES), key: z.enum(BIM_RULE_KEYS), value: z.string().max(1000),
  })).max(64),
}).refine(input => (input.id === null) === (input.revision === 0));
const actionSchema = z.strictObject({ revision: revision.positive(), comment: z.string().trim().max(1000).regex(/^[^\0]*$/) });
const stale = () => conflict(msg("cde:bim.stale"));

async function scope(db: Db, access: ProjectAccess): Promise<Scope> {
  const { project, principal, isProjectAdmin, user } = access;
  const writable = !project.closedAt && !project.archived && user.token?.scope !== "read"
    && menuLevel(project.settings.menu, "bep", principal.roleIds ?? [], isProjectAdmin) === "edit";
  if (!writable || isProjectAdmin) return { access, canCreate: writable };
  const tree = await FolderTree.load(db, project.id);
  const canCreate = [...tree.byId.keys()].some(id => can(tree.permission(principal, id).level, "edit"));
  return { access, canCreate };
}

function dto(row: Row, actor?: Scope): BimDocumentDto {
  const { editorIds, updatedAt, submittedAt, decidedAt, ...data } = row;
  const admin = actor?.access.isProjectAdmin ?? false;
  const userId = actor?.access.user.id;
  const canReject = !!actor?.canCreate && admin && row.status === "review";
  return {
    ...data, updatedAt: updatedAt.toISOString(), submittedAt: submittedAt?.toISOString() ?? null,
    decidedAt: decidedAt?.toISOString() ?? null,
    canEdit: !!actor?.canCreate && row.status === "draft" && (admin || userId === row.authorId),
    canApprove: canReject && !!userId && userId !== row.authorId && userId !== row.submittedBy && !editorIds.includes(userId),
    canReject,
  };
}

/** The only rules in force are those on the active approved version of each kind. */
export async function loadApprovedBimDocuments(db: Db, projectId: string): Promise<BimDocumentDto[]> {
  const rows = await db.select().from(docs).where(and(eq(docs.projectId,projectId),eq(docs.status,"approved")))
    .orderBy(asc(docs.kind));
  return rows.map(row => dto(row));
}

/** Enforcement uses the ordered clause identifiers only, never the document text. */
export async function loadApprovedBimRules(db: Db, projectId: string) {
  const rows = await db.select({
    projectId: docs.projectId, kind: docs.kind, version: docs.version, rules: docs.rules,
    sectionIds: sql<string[]>`jsonb_path_query_array(${docs.sections}, '$[*].id')`,
  }).from(docs).where(and(eq(docs.projectId, projectId), eq(docs.status, "approved"))).orderBy(asc(docs.kind));
  return rows.map(({sectionIds, ...row}) => ({...row, sections: sectionIds.map(id => ({id}))}));
}

async function record(tx: Db, row: Row, userId: string, action: string) {
  const {projectId, id, kind, version, revision, status} = row;
  await audit(tx, {projectId, userId, action:"bim." + action, targetType:"bim_document", targetId:id,
    details:{kind,version,revision,status}});
}

// Lock the project before reading any versions. This serializes first drafts as well as
// approvals of different kinds whose combined rules could otherwise conflict.
async function write(db: Db, pid: string, user: AuthUser, run: (tx: Db, actor: Scope) => Promise<Row>) {
  if (!isUuid(pid)) throw notFound();
  return db.transaction(async tx => {
    await tx.select({ id: projects.id }).from(projects).where(eq(projects.id,pid)).for("no key update");
    const access = await projectAccess(tx,pid,user);
    if (access.project.closedAt) throw projectClosedError();
    if (access.project.archived) throw projectArchivedError();
    const actor = await scope(tx,access);
    if (!actor.canCreate) throw forbidden(msg("cde:bim.editRequired"));
    return dto(await run(tx,actor), actor);
  });
}

async function loadVersion(tx: Db, projectId: string, id: string, expectedRevision: number, status: Row["status"]) {
  const [row] = await tx.select().from(docs).where(and(eq(docs.projectId,projectId),eq(docs.id,id)));
  if (!row) throw notFound();
  if (row.revision !== expectedRevision || row.status !== status) throw stale();
  return row;
}

async function saveDraft(tx: Db, actor: Scope, input: BimDraftInput) {
  const { user, project: { id: projectId } } = actor.access;
  const { id, revision, kind, sections, rules, title } = input;
  if (!validateBimRules(sections,rules)) throw badRequest(msg("cde:bim.invalidRules"));
  if (!id) {
    const [last] = await tx.select({version:docs.version, status:docs.status}).from(docs)
      .where(and(eq(docs.projectId,projectId),eq(docs.kind,kind))).orderBy(desc(docs.version)).limit(1);
    if (last?.status === "draft" || last?.status === "review") throw conflict(msg("cde:bim.open"));
    const [row] = await tx.insert(docs).values({
      projectId, kind, version:(last?.version ?? 0) + 1, sections, rules, title, authorId:user.id, authorName:user.name,
    }).returning();
    await record(tx,row!,user.id,"created");
    return row!;
  }
  const current = await loadVersion(tx,projectId,id,revision,"draft");
  if (!dto(current,actor).canEdit) throw forbidden(msg("cde:bim.authorOnly"));
  if (kind !== current.kind) throw badRequest(msg("cde:bim.kind"));
  const editorIds = [...new Set([...current.editorIds,user.id])];
  const [updated] = await tx.update(docs).set({title, sections, rules, editorIds, revision:revision+1, updatedAt:new Date()})
    .where(and(eq(docs.projectId,projectId),eq(docs.id,id),eq(docs.revision,revision))).returning();
  if (!updated) throw stale();
  await record(tx,updated,user.id,"updated");
  return updated;
}

async function approve(tx: Db, row: Row, userId: string, now: Date) {
  const active = await loadApprovedBimDocuments(tx,row.projectId);
  if (!validateBimPolicy([...active.filter(d => d.kind !== row.kind),row])) throw conflict(msg("cde:bim.policyConflict"));
  const previous = active.find(d => d.kind === row.kind);
  if (!previous) return;
  const [replaced] = await tx.update(docs).set({status:"superseded",revision:previous.revision+1,updatedAt:now})
    .where(and(eq(docs.projectId,row.projectId),eq(docs.id,previous.id),eq(docs.status,"approved"))).returning();
  if (!replaced) throw stale();
  await record(tx,replaced,userId,"superseded");
}

export async function bimDocumentRoutes(api: FastifyInstance, deps: AppDeps) {
  const {db} = deps;
  const path = "/projects/:pid/bep";
  type Project = { Params:{pid:string} };
  type Item = { Params:{pid:string;id:string;action:string} };
  api.get<Project>(path, async (req,reply): Promise<BimRegisterDto> => {
    reply.header("Cache-Control","private, no-store");
    const access = await projectAccess(db,req.params.pid,req.user!);
    const actor = await scope(db,access);
    const rows = await db.select().from(docs).where(eq(docs.projectId,access.project.id))
      .orderBy(asc(docs.kind),desc(docs.version));
    const { enabled, allowExternal } = await getProjectAiPolicy(db,access.project.id);
    const mode = await getAiMode(db);
    return {canCreate:actor.canCreate,canInspect:access.isProjectAdmin && !viaOutsideConnection(access),
      ai:{enabled:enabled && mode !== "off",allowExternal,systemAllows:mode==="allow_external",installed:aiInstalled()},
      documents:rows.map(row=>dto(row,actor))};
  });
  api.get<Project>(path+"/compliance",async (req,reply) => {
    reply.header("Cache-Control","private, no-store");
    const access = await projectAccess(db,req.params.pid,req.user!);
    requireProjectAdmin(access);
    if (viaOutsideConnection(access)) throw forbidden();
    return loadBimCompliance(db,access);
  });
  async function author(pid:string,user:AuthUser) {
    const access = await projectAccess(db,pid,user);
    if (viaOutsideConnection(access) || !(await scope(db,access)).canCreate) throw forbidden(msg("cde:bim.editRequired"));
    return access;
  }
  api.put<Project>(path+"/ai-settings",async req => {
    const {project,user,isProjectAdmin} = await author(req.params.pid,req.user!);
    if (!isProjectAdmin || user.token?.kind!=="session" || aiInstalled()) throw forbidden();
    const { allowExternal } = z.strictObject({allowExternal:z.boolean()}).parse(req.body);
    await loadPrivacyState(db);
    await db.transaction(async tx => {
      const projectId = project.id;
      if (allowExternal && (await getAiMode(tx)!=="allow_external" || !(await getProjectAiPolicy(tx,projectId)).enabled)) {
        throw forbidden(msg("cde:bim.aiDisabled"));
      }
      const update = {allowExternal,updatedAt:new Date(),updatedBy:user.id};
      await tx.insert(projectAiSettings).values({projectId,...update})
        .onConflictDoUpdate({target:projectAiSettings.projectId,set:update});
      await audit(tx,{projectId,userId:user.id,action:"bim.project_ai_policy",targetType:"project",targetId:projectId,
        details:{allowExternal}});
    });
    return {allowExternal};
  });
  let extracting = false;
  api.post<Project>(path+"/import",async (req,reply) => {
    reply.header("Cache-Control","private, no-store");
    const { project } = await author(req.params.pid,req.user!);
    const invalid = () => badRequest(msg("cde:bim.importInvalid"));
    if (!req.isMultipart()) throw invalid();
    const limit = Math.min(deps.maxUploadBytes ?? BIM_IMPORT_MAX_BYTES,BIM_IMPORT_MAX_BYTES);
    let file: { name:string; bytes:Buffer } | undefined;
    for await (const part of req.parts({limits:{files:1,fields:0,fileSize:limit}})) {
      if (part.type!=="file") throw invalid();
      if (file || part.fieldname!=="file" || !/\.(pdf|docx)$/i.test(part.filename)) {
        part.file.resume();
        throw invalid();
      }
      file = {name:part.filename,bytes:await part.toBuffer()};
      if (part.file.truncated) throw new HttpError(413,"bim_import_limit",msg("cde:bim.importLimit"));
    }
    if (!file) throw invalid();
    if (extracting) throw new HttpError(429,"busy",msg("cde:bim.busy"));
    extracting = true;
    try {
      const ocr = /\.pdf$/i.test(file.name) && await searchOcrEnabled(db) && (await loadSheetSettings(db,project.id)).ocr;
      return await extractBimSections(file.bytes,file.name,{ocr});
    } finally { extracting = false; }
  });
  api.post<Project>(path+"/suggest", {bodyLimit:256*1024}, async (req,reply) => {
    reply.header("Cache-Control","private, no-store");
    return analyzeBim(deps,await author(req.params.pid,req.user!),req);
  });
  api.post<Project>(path, req => write(db,req.params.pid,req.user!, (tx,actor) =>
    saveDraft(tx,actor,draftSchema.parse(req.body))));
  api.post<Item>(path + "/:id/:action", req => write(db,req.params.pid,req.user!, async (tx,actor) => {
    const {user,project:{id:projectId}} = actor.access;
    const id = z.uuid().parse(req.params.id);
    const action = z.enum(["submit","approve","reject"]).parse(req.params.action);
    const {revision,comment} = actionSchema.parse(req.body);
    if (action !== "submit") requireProjectAdmin(actor.access);
    const row = await loadVersion(tx,projectId,id,revision,action === "submit" ? "draft" : "review");
    const permissions = dto(row,actor);
    const now = new Date();
    if (action === "submit") {
      if (!permissions.canEdit) throw forbidden(msg("cde:bim.authorOnly"));
      if (row.sections.some(s=>!s.body.trim())) throw badRequest(msg("cde:bim.blank"));
    } else if (action === "approve") {
      if (!permissions.canApprove) throw forbidden(msg("cde:bim.independent"));
      await approve(tx,row,user.id,now);
    } else if (!comment) throw badRequest(msg("cde:bim.reason"));
    const [updated] = await tx.update(docs).set({
      revision:revision+1, updatedAt:now, comment,
      ...(action === "submit"
        ? {status:"review" as const, submittedAt:now, submittedBy:user.id}
        : {status:action === "approve" ? "approved" as const : "rejected" as const, decidedAt:now,
          decidedBy:user.id, decisionName:user.name}),
    }).where(and(eq(docs.projectId,projectId),eq(docs.id,id),eq(docs.revision,revision))).returning();
    if (!updated) throw stale();
    await record(tx,updated,user.id,action === "submit" ? "submitted" : updated.status);
    return updated;
  }));
}
