import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type {
  DesignAction, DesignChangeDetail, DesignChangeSummary, DesignDrawing, DesignEvent, DesignPerson, DesignVerification,
} from "@sitekeep/shared";
import type { Db } from "../db/index.js";
import {
  companies, designChanges, designEvents, files, fileVersions, projectMembers, users,
} from "../db/schema.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, conflict, notFound } from "../core/platform/http.js";
import { projectAccess } from "../core/security/access.js";
import { msg } from "../i18n/index.js";
import { folderDisplayPath } from "../modules/documents/path.js";
import { notify } from "../workflow/service.js";
import { fileVisible, type Ctx } from "./routes/coordination.js";

export type Change = typeof designChanges.$inferSelect;
type File = typeof files.$inferSelect;
export const stale = () => conflict(msg("coordination:design.stale"));
export const unavailable = () => badRequest(msg("coordination:design.actor"));

export async function roster(db:Db, ctx:Ctx) {
  const members=await db.select({
    id:users.id, name:users.name, company:companies.name,
  }).from(projectMembers).innerJoin(users,eq(users.id,projectMembers.userId))
    .leftJoin(companies,sql`${companies.id}=coalesce(${projectMembers.companyId},${users.companyId})`)
    .where(and(eq(projectMembers.projectId,ctx.a.project.id),eq(users.disabled,false)))
    .orderBy(asc(users.name),asc(users.id));
  // A system administrator may have created the project without a membership row.
  if (!members.some(m=>m.id===ctx.a.user.id) && ctx.a.user.isAdmin) {
    const cid=ctx.a.principal.companyId;
    const [org]=cid ? await db.select().from(companies).where(eq(companies.id,cid)) : [];
    members.push({id:ctx.a.user.id,name:ctx.a.user.name,company:org?.name ?? null});
  }
  return new Map(members.map(m=>[m.id,m]));
}

export function member(people:Map<string,DesignPerson>,id:string) {
  const user=people.get(id);
  if (!user) throw unavailable();
  return user;
}

export async function drawingOptions(db:Db,ctx:Ctx,ids?:string[]):Promise<DesignDrawing[]> {
  if (ids && !ids.length) return [];
  const rows=await db.select({file:files,versionId:fileVersions.id}).from(files)
    .innerJoin(fileVersions,and(eq(fileVersions.fileId,files.id),eq(fileVersions.version,files.currentVersion)))
    .where(and(eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt),
      sql`lower(${files.name}) ~ '\\.(pdf|dwg|dxf|dwf|dgn)$'`,ids ? inArray(fileVersions.id,ids) : undefined))
    .orderBy(asc(files.name),asc(files.id));
  const visible=rows.filter(r=>fileVisible(ctx,r.file));
  if (ids && visible.length!==ids.length) throw badRequest(msg("coordination:design.drawings"));
  return visible.map(({file,versionId})=>({
    fileId:file.id,fileName:file.name,versionId,version:file.currentVersion,
    folderId:file.folderId,folderPath:folderDisplayPath(ctx.tree,file.folderId),
  }));
}

// Access follows current folder permissions for every reference, including drawings.
// Scope commercial and schedule information to participants and project administrators.
export async function linkedFiles(db:Db,ctx:Ctx,ids:string[],lock=false) {
  const query=db.select().from(files)
    .where(and(inArray(files.id,[...new Set(ids)]),eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt)))
    .orderBy(asc(files.id));
  const rows=lock ? await query.for("update") : await query;
  return new Map(rows.filter(f=>fileVisible(ctx,f)).map(f=>[f.id,f]));
}

export function related(row:Change,ctx:Ctx) {
  const p=row.proposal;
  return ctx.a.isProjectAdmin || [p.creator,p.owner,...p.approvers].some(m=>m.id===ctx.a.user.id);
}

export function fileIds(row:Change) {
  return [row.fileId,...row.proposal.drawings.map(d=>d.fileId)];
}

export async function ensureReaders(db:Db,ctx:Ctx,ids:string[],docs:Map<string,File>) {
  const readers=await db.select().from(users).where(and(inArray(users.id,[...new Set(ids)]),eq(users.disabled,false)));
  if (readers.length!==new Set(ids).size) throw unavailable();
  for (const user of readers) {
    const a=await projectAccess(db,ctx.a.project.id,user);
    if (![...docs.values()].every(f=>fileVisible({a,tree:ctx.tree},f))) throw unavailable();
  }
}

function matched(check:DesignVerification|null) {
  return !!check?.results.length && check.results.every(r=>r.result==="matched");
}

export function summary(row:Change,file:File):DesignChangeSummary {
  const {id,number,fileId,revision,status,step,verification,createdAt}=row;
  const {targets,drawings,justification,impact,...rest}=row.proposal;
  return {...rest,id,number,fileId,revision,status,step,createdAt:createdAt.toISOString(),
    targetCount:targets.length,drawingCount:drawings.length,currentVersion:file.currentVersion,
    verifiedVersion:verification?.version ?? null,matched:matched(verification)};
}

export function actions(row:Change,ctx:Ctx,currentVersion:number):DesignAction[] {
  const actions:DesignAction[]=[];
  const {user,isProjectAdmin}=ctx.a;
  const p=row.proposal;
  if (row.status==="review") {
    if (p.approvers[row.step]?.id===user.id && p.creator.id!==user.id) actions.push("approve","reject");
    if (p.creator.id===user.id || isProjectAdmin) actions.push("withdraw");
  }
  if (row.status==="approved") {
    if ((isProjectAdmin || user.id===p.owner.id) && currentVersion>p.toVersion) actions.push("verify");
    if ((isProjectAdmin || user.id===p.approvers.at(-1)?.id) &&
        row.verification?.version===currentVersion && matched(row.verification)) actions.push("close");
  }
  return actions;
}

export async function readChange(db:Db,ctx:Ctx,id:string,lock=false) {
  const query=db.select().from(designChanges).where(and(eq(designChanges.projectId,ctx.a.project.id),eq(designChanges.id,id)));
  const [row]=lock ? await query.for("update") : await query;
  if (!row || !related(row,ctx)) throw notFound();
  const ids=fileIds(row);
  const visible=await linkedFiles(db,ctx,ids,lock);
  if (ids.some(key=>!visible.has(key))) throw notFound();
  return {row,file:visible.get(row.fileId)!};
}

export async function detail(db:Db,ctx:Ctx,row:Change,file:File):Promise<DesignChangeDetail> {
  const events=await db.select({event:designEvents.event}).from(designEvents)
    .where(eq(designEvents.changeId,row.id)).orderBy(asc(designEvents.revision));
  const [latest]=await db.select({id:fileVersions.id}).from(fileVersions)
    .where(and(eq(fileVersions.fileId,row.fileId),eq(fileVersions.version,file.currentVersion)));
  return {...row.proposal,...summary(row,file),events:events.map(e=>e.event),verification:row.verification,
    latestId:latest?.id ?? null,actions:actions(row,ctx,file.currentVersion)};
}

// Write event, audit entry and in-app notification within the same transaction.
export async function recordEvent(db:Db,row:Change,event:DesignEvent) {
  const {id,projectId,number,proposal,revision,status,step}=row;
  await db.insert(designEvents).values({changeId:id,revision,event});
  await audit(db,{projectId,userId:event.actor.id,action:"ifc.design."+event.action,targetType:"design_change",
    targetId:id,details:{number,revision,status,step,from:proposal.from,to:proposal.to,checked:event.verification?.versionId}});
  const next=status==="review" ? proposal.approvers[step] :
    status==="approved" && event.action==="approve" ? proposal.owner :
    event.action==="verify" ? proposal.approvers.at(-1) : proposal.creator;
  const recipients=[next?.id,proposal.creator.id, ...(status==="closed" ? [proposal.owner.id] : [])]
    .filter((uid):uid is string=>!!uid && uid!==event.actor.id);
  await notify(db,recipients,{projectId,actorId:event.actor.id,kind:"ifc.design",mail:false,
    title:msg("coordination:design.notice",{number}),link:"/projects/"+projectId+"/coordination/requests/"+id});
}
