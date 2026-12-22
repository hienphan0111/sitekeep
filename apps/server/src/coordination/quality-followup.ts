import { createHash } from "node:crypto";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { IssuePriority, IssueViewpoint, ModelQuality, QualityComparison, QualityFinding, QualityRun } from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, conflict } from "../core/platform/http.js";
import type { Db } from "../db/index.js";
import { files, issues, projectMembers, projects, qualityLinks, qualityRuns, qualityTracks, users } from "../db/schema.js";
import { msg } from "../i18n/index.js";
import { standardForFolder } from "../modules/documents/naming-routes.js";
import { requireModule } from "../projects/modules.js";
import { notifyIssuesAssigned } from "./issue-assigned.js";
import { qualityPolicy, qualityReport, type Source } from "./quality.js";
import type { Ctx } from "./routes/coordination.js";
import { checkCustomFields, insertIssue } from "./routes/issues.js";

export type Run = typeof qualityRuns.$inferSelect;
type Assignment = { assigneeUserId:string; priority:IssuePriority; dueDate:string };
const digest = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");

export async function ruleKey(db: Db, ctx: Ctx, folderId: string, revision: number) {
  return digest([revision, await standardForFolder(db,ctx.tree,folderId)]);
}

// EXPRESS identifiers are not stable after IFC export. Never use one alone to match two versions.
function finding(item: ModelQuality["issues"][number], versionId:string, ids:Map<string,string>): QualityFinding {
  const locatable = !!item.kind && ids.get(item.guid)===item.kind;
  const pair = item.code==="duplicate" && item.peer && ids.get(item.peer)===item.kind;
  const identity = item.expressId===0 ? "file" : locatable && (item.code!=="duplicate" || pair)
    ? (pair ? [item.guid,item.peer].sort() : item.guid) : [versionId,item.expressId];
  const detail = item.code==="naming" || pair ? "" : item.detail;
  return { ...item, locatable, key:digest([item.code,item.kind,identity,detail]) };
}

export function compareQuality(previous: Pick<Run,"findings"|"version"|"count">, findings:QualityFinding[],
  count:number, ids:Map<string,string>): QualityComparison {
  const current = new Set(findings.map(f=>f.key));
  const incomplete = previous.count>previous.findings.length || count>findings.length;
  const result: QualityComparison = { base:previous.version, remaining:0, added:0, fixed:[], uncertain:[], incomplete };
  for (const item of previous.findings) {
    if (current.has(item.key)) { result.remaining++; continue; }
    const sameElement = item.locatable && ids.get(item.guid)===item.kind &&
      (item.code!=="duplicate" || (!!item.peer && ids.get(item.peer)===item.kind));
    if (!incomplete && (item.expressId===0 || sameElement)) result.fixed.push(item);
    else result.uncertain.push(item);
  }
  result.added = findings.length-result.remaining;
  return result;
}

export async function saveQuality(deps: AppDeps, ctx: Ctx, source: Source, automatic:boolean, lang?:string) {
  const { db, jobs } = deps;
  const { rules, revision } = await qualityPolicy(db,ctx.a.project.id);
  const fileId = source.files.id;
  const versionId = source.file_versions.id;
  const signature = await ruleKey(db,ctx,source.files.folderId,revision);
  let identities = new Map<string,string>();
  const report = await qualityReport({ db,jobs,lang },ctx.tree,source,rules,ids=>{ identities=ids; })
    .catch(()=>{ throw badRequest(msg("coordination:errors.qualityFailed",{name:source.files.name})); });
  const findings = report.issues.slice(0,500).map(i=>finding(i,versionId,identities));
  const count = Object.values(report.checks).reduce((n,c)=>n+c.failed,0);
  const { run, tracking } = await db.transaction(async tx=>{
    const [file] = await tx.select().from(files).where(eq(files.id,fileId)).for("update");
    if (!file || file.deletedAt || file.name!==source.files.name || file.folderId!==source.files.folderId ||
        (await qualityPolicy(tx,ctx.a.project.id)).revision!==revision) throw conflict(msg("coordination:errors.qualityStale"));
    const [tracking] = await tx.select().from(qualityTracks).where(eq(qualityTracks.fileId,fileId));
    if (automatic && (!tracking?.watching || tracking.ownerId!==ctx.a.user.id || file.currentVersion!==report.version))
      throw conflict(msg("coordination:errors.qualityStale"));
    const [previous] = await tx.select().from(qualityRuns).where(and(eq(qualityRuns.fileId,fileId),
      eq(qualityRuns.ruleKey,signature),lt(qualityRuns.version,report.version))).orderBy(desc(qualityRuns.version)).limit(1);
    const comparison = previous ? compareQuality(previous,findings,count,identities) : null;
    const values = { score:report.score, count, findings, comparison };
    const [run] = await tx.insert(qualityRuns).values({ ...values,fileId,versionId,version:report.version,revision,
      ruleKey:signature,automatic,companyId:tracking?.companyId }).onConflictDoUpdate({
        target:[qualityRuns.versionId,qualityRuns.ruleKey],set:values,
      }).returning();
    return {run:run!,tracking};
  });
  return { report,run,tracking };
}

export async function qualityDetails(db:Db, saved:Awaited<ReturnType<typeof saveQuality>>, current:boolean): Promise<QualityRun> {
  const { report,run,tracking } = saved;
  const keys = [...run.findings, ...run.comparison?.fixed ?? [], ...run.comparison?.uncertain ?? []].map(i=>i.key);
  const links = keys.length ? await db.select({ key:qualityLinks.key, id:issues.id, number:issues.number, status:issues.status,
    dueDate:issues.dueDate, assigneeUserId:issues.assigneeUserId }).from(qualityLinks).innerJoin(issues,eq(issues.id,qualityLinks.issueId))
    .where(and(eq(qualityLinks.fileId,run.fileId),inArray(qualityLinks.key,keys))) : [];
  return { ...report, issues:run.findings, runId:run.id, fileId:run.fileId, current, comparison:run.comparison,
    links:Object.fromEntries(links.map(({key,...issue})=>[key,issue])),
    tracking:{ companyId:run.companyId, watching:!!tracking?.watching, assignment:tracking?.assignment ?? null },
    paused:!!tracking?.assignment && tracking.ruleKey!==run.ruleKey };
}

export async function qualityAssignee(db:Db, ctx:Ctx, id:string) {
  requireModule(ctx.a,"issues");
  const [member] = await db.select({ id:users.id }).from(projectMembers).innerJoin(users,eq(users.id,projectMembers.userId))
    .where(and(eq(projectMembers.projectId,ctx.a.project.id),eq(projectMembers.userId,id),eq(users.disabled,false)));
  if (!member) throw badRequest(msg("coordination:errors.assigneeNotMember"));
  checkCustomFields(ctx.a.project.settings?.issueFields,{}, {isNew:true});
}

function viewpoint(run:Run, item:QualityFinding): IssueViewpoint | null {
  if (!item.locatable) return null;
  return { snapshotOnly:true, camera:{position:[8,8,8],target:[0,0,0],projection:"perspective",fov:45},
    fileVersionIds:[run.versionId],selection:[item.guid],coloring:[{color:"DB4848",guids:[item.guid]}] };
}

export async function assignFindings(db:Db, ctx:Ctx, run:Run, indices:number[], assignment:Assignment, automatic=false) {
  await qualityAssignee(db,ctx,assignment.assigneeUserId);
  const projectId = ctx.a.project.id;
  const created = await db.transaction(async tx=>{
    await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
    const [file] = await tx.select().from(files).where(eq(files.id,run.fileId)).for("update");
    if (!file || file.deletedAt || file.currentVersion!==run.version ||
        (await qualityPolicy(tx,projectId)).revision!==run.revision) throw conflict(msg("coordination:errors.qualityStale"));
    if (automatic) {
      const [track] = await tx.select().from(qualityTracks).where(eq(qualityTracks.fileId,run.fileId));
      if (!track?.watching || track.fromVersion>=run.version || track.ownerId!==ctx.a.user.id || track.ruleKey!==run.ruleKey ||
          track.assignment?.assigneeUserId!==assignment.assigneeUserId || track.assignment.priority!==assignment.priority) return [];
    }
    const existing = await tx.select({key:qualityLinks.key}).from(qualityLinks).where(and(eq(qualityLinks.fileId,run.fileId),
      inArray(qualityLinks.key,run.findings.map(i=>i.key))));
    const taken = new Set(existing.map(e=>e.key));
    const titles = { naming:"Tên hồ sơ", identity:"Tên và GlobalId", property:"Thuộc tính", classification:"Phân loại",
      duplicate:"Nghi trùng", frame:"Hệ tọa độ", level:"Cao độ", grid:"Trục" };
    const rows = [];
    for (const index of indices) {
      if (automatic && rows.length>=50) break;
      const item = run.findings[index];
      if (!item) throw badRequest(msg("coordination:errors.qualityStale"));
      if (taken.has(item.key) || (automatic && item.expressId && !item.locatable)) continue;
      const target = [item.kind,item.expressId ? "#"+item.expressId : "",item.guid].filter(Boolean).join(" · ");
      const title = ["[BIM QA]",file.name,titles[item.code],item.detail].join(" · ").slice(0,300);
      const row = await insertIssue(tx,projectId,ctx.a.user.id,{
        ...assignment, title, type:"Kalite", labels:["NNI-QA",item.code], viewpoint:viewpoint(run,item),
        description:[file.name+" · V"+run.version,target,item.detail].filter(Boolean).join("\n").slice(0,10000),
      });
      await tx.insert(qualityLinks).values({fileId:run.fileId,key:item.key,issueId:row.id});
      taken.add(item.key);
      rows.push(row);
    }
    return rows;
  });
  await notifyIssuesAssigned(db,projectId,created,assignment.assigneeUserId,ctx.a.user.id);
  for (const issue of created) await audit(db,{projectId,userId:ctx.a.user.id,action:"issue.created",targetType:"issue",
    targetId:issue.id,details:{number:issue.number,title:issue.title,qualityRun:run.id,automatic}});
  return {created:created.length};
}
