import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { BoqConfig, BoqLink, BoqReport, BoqSide } from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import type { Db } from "../db/index.js";
import { boqBooks, boqLinks, boqModels, files, projects, versionIndexes } from "../db/schema.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../core/platform/http.js";
import { requireProjectAdmin } from "../core/security/access.js";
import { impactPair } from "../doccompare/routes/impact.js";
import { msg } from "../i18n/index.js";
import { ensureUpgradeJob, ifcVersion, preparing, versionModelIndex, type LoadedVersion } from "../model/service.js";
import { fileVisible, type Ctx } from "./routes/coordination.js";
import { readChange, roster } from "./design-changes.js";
import { calculateBoq, type BoqSource } from "./boq-engine.js";

export const revision=z.number().int().min(0).max(2147483646);
const code=z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/).transform(s=>s.toUpperCase());
const label=z.string().trim().max(160);
const rate=z.object({code,name:label.min(1),source:z.string().trim().max(200),unit:z.enum(["count","length","area","volume"]),
  price:z.number().int().min(0).max(1e12).nullable()}).strict();
const rule=z.object({ifcClass:z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/),type:label,material:label,code}).strict();
const override=z.object({guid:z.string().regex(/^[0-3][0-9A-Za-z_$]{21}$/).refine(s=>!/^0+$/.test(s)),code}).strict();
const settings=z.object({revision,rates:z.array(rate).max(1000),rules:z.array(rule).max(2000),
  overrides:z.array(override).max(2000),budget:z.number().int().min(0).max(1e15).nullable(),
  readers:z.array(z.string().uuid()).max(200)}).strict();
export const selection=z.object({to:z.string().uuid(),from:z.string().uuid().optional(),changeId:z.string().uuid().optional()});
export type Selection=z.infer<typeof selection>;
const invalid=()=>badRequest(msg("coordination:boq.mapping"));
export const staleBook=()=>conflict(msg("coordination:boq.stale"));

/** A single statement reads the project price revision and the file-specific mappings together. */
export async function configuration(db:Db,ctx:Ctx,fileId:string):Promise<BoqConfig> {
  const [row]=await db.select({file:files,book:boqBooks,model:boqModels}).from(files)
    .leftJoin(boqBooks,eq(boqBooks.projectId,files.projectId))
    .leftJoin(boqModels,and(eq(boqModels.fileId,files.id),eq(boqModels.projectId,files.projectId)))
    .where(and(eq(files.id,fileId),eq(files.projectId,ctx.a.project.id),isNull(files.deletedAt)));
  if (!row || !fileVisible(ctx,row.file)) throw notFound();
  const {book,model}=row;
  if (!ctx.a.isProjectAdmin && !book?.readers.includes(ctx.a.user.id)) throw forbidden(msg("coordination:boq.access"));
  if (!/\.ifc$/i.test(row.file.name)) throw badRequest(msg("doccompare:errors.impactVersions"));
  return {revision:book?.revision ?? 0,rates:book?.rates ?? [],rules:book?.rules ?? [],
    readers:ctx.a.isProjectAdmin ? book?.readers ?? [] : [],budget:model?.budget ?? null,overrides:model?.overrides ?? []};
}

export async function saveBook(db:Db,ctx:Ctx,fileId:string,body:unknown) {
  requireProjectAdmin(ctx.a);
  const input=settings.parse(body);
  const {rates,rules,readers,overrides,budget}=input;
  const codes=new Set(rates.map(r=>r.code));
  const keys=rules.map(r=>JSON.stringify([r.ifcClass.replace(/^ifc/i,""),r.type,r.material]).normalize("NFC").toLowerCase());
  if (codes.size!==rates.length || new Set(keys).size!==keys.length ||
      new Set(readers).size!==readers.length || new Set(overrides.map(r=>r.guid)).size!==overrides.length ||
      [...rules,...overrides].some(r=>!codes.has(r.code))) throw invalid();
  const projectId=ctx.a.project.id;
  return db.transaction(async tx=>{
    // Serialize creation as well as edits. An edit on a different model changes the same catalogue.
    await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
    const current=await configuration(tx,ctx,fileId);
    if (current.revision!==input.revision) throw staleBook();
    const people=await roster(tx,ctx);
    if (readers.some(id=>!people.has(id))) throw badRequest(msg("coordination:errors.assigneeNotMember"));
    const others=await tx.select({overrides:boqModels.overrides}).from(boqModels)
      .where(and(eq(boqModels.projectId,projectId),ne(boqModels.fileId,fileId)));
    if (others.some(o=>o.overrides.some(r=>!codes.has(r.code)))) throw invalid();
    const values={revision:input.revision+1,rates,rules,readers};
    await tx.insert(boqBooks).values({projectId,...values}).onConflictDoUpdate({target:boqBooks.projectId,set:values});
    await tx.insert(boqModels).values({projectId,fileId,budget,overrides})
      .onConflictDoUpdate({target:boqModels.fileId,set:{budget,overrides}});
    await audit(tx,{projectId,userId:ctx.a.user.id,action:"ifc.boq.updated",targetType:"file",targetId:fileId,
      details:{revision:values.revision,items:rates.length,rules:rules.length,overrides:overrides.length,readers}});
    return {revision:values.revision};
  });
}

const ref=(v:LoadedVersion)=>({id:v.version.id,version:v.version.version,fileId:v.file.id,fileName:v.file.name});
const source=(v:LoadedVersion,index:BoqSource["index"]):BoqSource=>({index,elementCount:v.version.ifcSummary?.elementCount ?? null});

export async function costReport(deps:AppDeps,ctx:Ctx,input:Selection) {
  const {db}=deps;
  const {project,user}=ctx.a;
  const {from,to,changeId}=input;
  const change=changeId ? (await readChange(db,ctx,changeId)).row : null;
  if (change && (change.proposal.from!==from || change.proposal.to!==to)) throw badRequest(msg("coordination:boq.scope"));
  const latest=await ifcVersion(db,project.id,to,user);
  const config=await configuration(db,ctx,latest.file.id);
  let before:BoqSource|null=null;
  let previous:LoadedVersion|null=null;
  let after:BoqSource;
  if (from) {
    const {pair}=await impactPair(deps,project.id,{from,to},user);
    previous=pair.a;
    before=source(pair.a,pair.oldIdx);
    after=source(pair.b,pair.newIdx);
  } else {
    const {index}=await versionModelIndex({db,storage:deps.storage,queue:deps.jobs},latest,{detail:true});
    if (!index.hasMeasures || !index.file.ambiguousGuids) {
      const [row]=await db.select().from(versionIndexes).where(eq(versionIndexes.versionId,to));
      if (row && await ensureUpgradeJob(db,deps.jobs,to,row.createdAt)) throw preparing([to]);
      if (!index.file.ambiguousGuids) throw new HttpError(422,"index_failed",msg("model:errors.indexUpgradeFailed"));
    }
    after=source(latest,index);
  }
  const scope=change ? new Set(change.proposal.targets.map(t=>t.guid)) : undefined;
  const results=calculateBoq(config,before,after,scope);
  const report:BoqReport={...results,revision:config.revision,budget:change ? null : config.budget,
    from:previous ? ref(previous) : null,to:ref(latest),change:change ? {id:change.id,number:change.number,
      title:change.proposal.title,costVnd:change.proposal.costVnd,
      canLink:ctx.a.isProjectAdmin && ["review","approved"].includes(change.status) && results.delta!==null} : null};
  return {report,latest};
}

export function toLink(row:typeof boqLinks.$inferSelect):BoqLink {
  return {...row.snapshot,id:row.id,changeId:row.changeId,revision:row.revision,createdAt:row.createdAt.toISOString()};
}

export async function linkReport(deps:AppDeps,ctx:Ctx,changeId:string,revision:number) {
  requireProjectAdmin(ctx.a);
  const {db}=deps;
  const {row}=await readChange(db,ctx,changeId);
  const {from,to}=row.proposal;
  const {report}=await costReport(deps,ctx,{from,to,changeId});
  if (revision!==report.revision) throw staleBook();
  const before=report.before?.total,after=report.after.total,delta=report.delta;
  if (before==null || after===null || delta===null) throw conflict(msg("coordination:boq.incomplete"));
  const old=new Map(report.before!.lines.map(r=>[r.code,r]));
  const fresh=new Map(report.after.lines.map(r=>[r.code,r]));
  const lines=[...new Set([...old.keys(),...fresh.keys()])].sort().map(code=>{
    const a=old.get(code),b=fresh.get(code);
    const {name,unit,price,source}=(b ?? a)!;
    if (price===null || (a && (a.quantity===null || a.amount===null)) || (b && (b.quantity===null || b.amount===null)))
      throw conflict(msg("coordination:boq.incomplete"));
    return {code,name,unit,price,source,beforeQuantity:a?.quantity ?? 0,afterQuantity:b?.quantity ?? 0,
      before:a?.amount ?? 0,after:b?.amount ?? 0,delta:(b?.amount ?? 0)-(a?.amount ?? 0)};
  });
  const projectId=ctx.a.project.id;
  return db.transaction(async tx=>{
    await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
    const {row:locked}=await readChange(tx,ctx,changeId,true);
    const config=await configuration(tx,ctx,row.fileId);
    if (locked.revision!==row.revision || config.revision!==revision || !["review","approved"].includes(locked.status)) throw staleBook();
    const [created]=await tx.insert(boqLinks).values({revision,changeId,
      snapshot:{createdBy:ctx.a.user.name,before,after,delta,lines}}).onConflictDoNothing().returning();
    if (!created) throw conflict(msg("coordination:boq.duplicate"));
    await audit(tx,{projectId,userId:ctx.a.user.id,action:"ifc.boq.linked",targetType:"design_change",targetId:changeId,
      details:{revision,from,to,link:created.id,targets:row.proposal.targets.length}});
    return toLink(created);
  });
}

// Only aggregate quantities sharing a unit. Do not put rates, monetary amounts,
// free text, component identifiers, document names or work codes into a CLI prompt.
export function quantitiesOnly(side:BoqSide) {
  const units=(["count","volume","area","length"] as const).map(unit=>{
    const lines=side.lines.filter(l=>l.unit===unit);
    const sum=lines.reduce((n,l)=>n+(l.quantity ?? 0),0);
    return {unit,lines:lines.length,missing:lines.filter(l=>l.quantity===null).length,
      quantity:lines.every(l=>l.quantity!==null) && Number.isFinite(sum) ? +sum.toFixed(6) : null};
  });
  const issues:Record<string,number>={};
  for (const e of side.elements) if (e.issue) issues[e.issue]=(issues[e.issue] ?? 0)+1;
  return {elements:side.elements.length,priced:side.pricedCount,incomplete:side.incomplete,issues,units};
}
