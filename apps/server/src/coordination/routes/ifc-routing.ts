import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { IFC_DISCIPLINES, disciplinePair, ifcPairKey, ifcRule, pairLimit, pairViewpoint,
  type IfcCheck, type IfcRoute, type IfcScanPair } from "@sitekeep/shared";
import { audit } from "../../core/platform/audit.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/platform/http.js";
import { isUuid } from "../../core/security/access.js";
import type { Db } from "../../db/index.js";
import { files, fileVersions, ifcDecisions, ifcGeometry, ifcScans, issues, projects, users } from "../../db/schema.js";
import { msg } from "../../i18n/index.js";
import { projectModules, requireModule } from "../../projects/modules.js";
import { notifyIssuesAssigned } from "../issue-assigned.js";
import { qualityAssignee as validateAssignee } from "../quality-followup.js";
import { context, fileVisible, type Ctx } from "./coordination.js";
import { insertIssue } from "./issues.js";

type Scan = typeof ifcScans.$inferSelect;
const rule = z.object({
  discipline:z.enum(IFC_DISCIPLINES), assigneeUserId:z.string().uuid(),
  priority:z.enum(["low","normal","high","critical"]), days:z.number().int().min(1).max(365),
});
const group = z.string().min(3).max(12);
const manual = z.object({key:group,route:rule,indices:z.array(z.number().int().min(0).max(4999)).min(1).max(50)});
const missing = () => notFound(msg("coordination:entities.ifcScan"));
const stale = () => conflict(msg("coordination:errors.ifcStale"));

function pairKey(scan:Scan, p:IfcScanPair) {
  return ifcPairKey(scan.models[p.a.model]!.fileId,p.a.globalId,scan.models[p.b.model]!.fileId,p.b.globalId);
}

function validateGroup(scan:Scan, key:string, route:IfcRoute|null) {
  const valid = scan.models.some((m,i)=>scan.models.slice(i+1).some(n=>
    disciplinePair(m.discipline,n.discipline)===key && pairLimit(scan,m.discipline,n.discipline)!==null &&
    (!route || m.discipline===route.discipline || n.discipline===route.discipline)));
  if (!valid) throw badRequest(msg("coordination:errors.ifcStale"));
}

async function readScan(db:Db, ctx:Ctx, id:string, lock=false) {
  const query=db.select().from(ifcScans).where(and(eq(ifcScans.id,id),eq(ifcScans.projectId,ctx.a.project.id)));
  const [scan]=await (lock ? query.for("update") : query);
  if (!scan) throw missing();
  const select=db.select().from(files).where(and(eq(files.projectId,scan.projectId),
    inArray(files.id,scan.models.map(m=>m.fileId)),isNull(files.deletedAt))).orderBy(asc(files.id));
  const rows=await (lock ? select.for("share") : select);
  if (rows.length!==scan.models.length || rows.some(f=>!fileVisible(ctx,f))) throw missing();
  return {scan,rows,current:scan.models.every(m=>rows.find(f=>f.id===m.fileId)?.currentVersion===m.version)};
}

// Use the same file/GlobalId identity as the issue register, including older manually created topics.
async function linkedPairs(tx:Db, scan:Scan) {
  const existing=await tx.select({view:issues.viewpoint}).from(issues).where(and(eq(issues.projectId,scan.projectId),
    sql`'NNI-IFC'=ANY(${issues.labels})`));
  const versions=await tx.select({id:fileVersions.id,fileId:fileVersions.fileId}).from(fileVersions)
    .where(inArray(fileVersions.fileId,scan.models.map(m=>m.fileId)));
  const ids=new Map(versions.map(v=>[v.id,v.fileId]));
  const linked=new Set<string>();
  for (const {view} of existing) {
    if (view?.selection?.length!==2 || view.fileVersionIds.length!==2) continue;
    const [a,b]=view.fileVersionIds.map(id=>ids.get(id));
    if (a && b) linked.add(ifcPairKey(a,view.selection[0]!,b,view.selection[1]!));
  }
  return linked;
}

async function geometry(db:Db, scan:Scan) {
  const data=await db.select().from(ifcGeometry).where(inArray(ifcGeometry.versionId,scan.models.map(m=>m.versionId)));
  const classes=new Map(data.map(d=>[d.versionId,d.classes]));
  return (p:IfcScanPair)=>[p.a,p.b].every(side=>
    classes.get(scan.models[side.model]!.versionId)?.[side.globalId]===side.ifcClass);
}

async function assign(db:Db, ctx:Ctx, id:string, input?:z.infer<typeof manual>) {
  const projectId=ctx.a.project.id;
  const actor=ctx.a.user.id;
  const result=await db.transaction(async tx=>{
    const {scan,current}=await readScan(tx,ctx,id,true);
    if (!current || scan.status!=="done") throw stale();
    const routes:Record<string,IfcRoute>={};
    let indices:number[];
    if (input) {
      validateGroup(scan,input.key,input.route);
      routes[input.key]=input.route;
      indices=[...new Set(input.indices)];
    } else {
      if (!scan.autoSourceId || scan.dispatch) return null;
      const [root]=await tx.select().from(ifcScans).where(and(eq(ifcScans.projectId,projectId),
        eq(ifcScans.id,scan.autoSourceId))).for("update");
      if (!root?.watchKey || root.watchUserId!==actor || scan.createdBy!==actor) return null;
      // Only execute rules that were already in force when this version was queued.
      for (const [key,r] of Object.entries(scan.routing)) {
        const live=root.routing[key];
        if (live && live.assigneeUserId===r.assigneeUserId && live.discipline===r.discipline &&
            live.days===r.days && live.priority===r.priority) routes[key]=r;
      }
      const [prior]=await tx.select().from(ifcScans).where(and(eq(ifcScans.projectId,projectId),
        eq(ifcScans.status,"done"),lt(ifcScans.createdAt,scan.createdAt),
        or(eq(ifcScans.id,root.id),eq(ifcScans.autoSourceId,root.id)))).orderBy(desc(ifcScans.createdAt)).limit(1);
      const before=new Set((prior??root).pairs.map(p=>pairKey(prior??root,p)));
      indices=scan.pairs.flatMap((p,i)=>before.has(pairKey(scan,p)) ? [] : [i]);
    }
    for (const userId of new Set(Object.values(routes).map(r=>r.assigneeUserId))) await validateAssignee(tx,ctx,userId);
    await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
    const linked=await linkedPairs(tx,scan);
    const valid=await geometry(tx,scan);
    const decisions=await tx.select().from(ifcDecisions).where(eq(ifcDecisions.scanId,id)).orderBy(asc(ifcDecisions.revision));
    const status=new Map(decisions.map(d=>[d.pairIndex,d.status]));
    const rows=[];
    let skipped=0;
    for (const index of indices) {
      const pair=scan.pairs[index];
      if (!pair) throw badRequest(msg("coordination:errors.ifcStale"));
      const ma=scan.models[pair.a.model]!, mb=scan.models[pair.b.model]!;
      const group=disciplinePair(ma.discipline,mb.discipline);
      if (input && input.key!==group) throw badRequest(msg("coordination:errors.ifcStale"));
      const route=routes[group];
      if (!route) continue;
      const key=pairKey(scan,pair);
      if (rows.length>=50 || linked.has(key) || !valid(pair) || (status.get(index)??"open")!=="open") {
        skipped++;
        continue;
      }
      const due=new Date();
      due.setDate(due.getDate()+route.days);
      const details=[pair.a,pair.b].map(side=>{
        const file=scan.models[side.model]!;
        return file.fileName+" · V"+file.version+" · "+side.ifcClass+" · "+side.globalId;
      });
      const mode=scan.type==="hard"?"Giao cắt":"Khoảng hở";
      const limit=pairLimit(scan,ma.discipline,mb.discipline);
      const issue=await insertIssue(tx,projectId,actor,{
        title:("[IFC] "+group+" · "+(pair.a.name||pair.a.ifcClass)+" × "+(pair.b.name||pair.b.ifcClass)).slice(0,300),
        description:["Bộ môn xử lý · "+route.discipline,...details,mode+" · "+limit+" mm",
          "Khoảng cách có dấu · "+Number((pair.distance*1000).toFixed(2))+" mm"].join("\n").slice(0,10000),
        assigneeUserId:route.assigneeUserId,priority:route.priority,dueDate:due.toLocaleDateString("sv-SE"),
        labels:["NNI-IFC",group.replace("/","-"),"NNI-"+route.discipline],
        viewpoint:{...pairViewpoint(scan.models,pair),ifcScanId:id},
      });
      linked.add(key);
      rows.push(issue);
    }
    const summary={created:rows.length,skipped,failed:false};
    if (!input) await tx.update(ifcScans).set({dispatch:summary}).where(eq(ifcScans.id,id));
    return {rows,summary};
  });
  if (!result) return;
  for (const userId of new Set(result.rows.map(r=>r.assigneeUserId))) {
    await notifyIssuesAssigned(db,projectId,result.rows.filter(r=>r.assigneeUserId===userId),userId,actor);
  }
  for (const row of result.rows) await audit(db,{projectId,userId:actor,action:"issue.created",targetType:"issue",
    targetId:row.id,details:{number:row.number,title:row.title,scanId:id,automatic:!input}});
  return result.summary;
}

export async function routeNewClashes(db:Db, scan:Scan) {
  if (!scan.createdBy || !Object.keys(scan.routing).length) return;
  try {
    const [owner]=await db.select({id:users.id,name:users.name,email:users.email,isAdmin:users.isAdmin,companyId:users.companyId})
      .from(users).where(and(eq(users.id,scan.createdBy),eq(users.disabled,false)));
    if (!owner) throw forbidden();
    const ctx=await context(db,scan.projectId,owner);
    if (!ctx.a.isProjectAdmin || !projectModules(ctx.a.project).coordination) throw forbidden();
    await assign(db,ctx,scan.id);
  } catch {
    await db.update(ifcScans).set({dispatch:{created:0,skipped:0,failed:true}})
      .where(and(eq(ifcScans.id,scan.id),isNull(ifcScans.dispatch)));
  }
}

// Prove absence only for the same rule, same files, current versions and two unique, meshed elements.
async function check(db:Db, ctx:Ctx, iid:string):Promise<IfcCheck> {
  const [issue]=await db.select({view:issues.viewpoint,labels:issues.labels}).from(issues)
    .where(and(eq(issues.projectId,ctx.a.project.id),eq(issues.id,iid)));
  if (!issue) throw missing();
  const v=issue.view;
  if (!issue.labels?.includes("NNI-IFC") || !v?.ifcScanId || !isUuid(v.ifcScanId) ||
    v.selection?.length!==2 || v.fileVersionIds.length!==2) return {state:"unknown"};
  const {scan:origin,rows}=await readScan(db,ctx,v.ifcScanId);
  if (origin.status!=="done") return {state:"unknown"};
  const [a,b]=v.fileVersionIds.map(id=>origin.models.find(m=>m.versionId===id));
  if (!a || !b || a.fileId===b.fileId) return {state:"unknown"};
  const key=ifcPairKey(a.fileId,v.selection[0]!,b.fileId,v.selection[1]!);
  const pair=origin.pairs.find(p=>pairKey(origin,p)===key);
  if (!pair) return {state:"unknown"};
  const originalGeometry=await geometry(db,origin);
  if (!originalGeometry(pair)) return {state:"unknown"};
  const wanted=rows.map(f=>({fileId:f.id,version:f.currentVersion}));
  const meta=await db.select({id:ifcScans.id,models:ifcScans.models,type:ifcScans.type,toleranceMm:ifcScans.toleranceMm,
    matrix:ifcScans.matrix}).from(ifcScans).where(and(eq(ifcScans.projectId,origin.projectId),eq(ifcScans.status,"done"),
    eq(ifcScans.type,origin.type),sql`${ifcScans.models} @> ${JSON.stringify(wanted)}::jsonb`)).orderBy(desc(ifcScans.createdAt));
  const rule=ifcRule(origin);
  const latest=meta.find(r=>ifcRule(r)===rule);
  if (!latest) return {state:"pending"};
  const {scan,current}=await readScan(db,ctx,latest.id);
  if (!current) return {state:"pending"};
  const sides=[pair.a,pair.b].map(s=>({...s,model:scan.models.findIndex(m=>m.fileId===origin.models[s.model]!.fileId)}));
  const models=sides.map(side=>{
    const m=scan.models[side.model]!;
    return {fileName:m.fileName,version:m.version,globalId:side.globalId};
  });
  const result={models,scanId:scan.id,type:scan.type,toleranceMm:pairLimit(origin,a.discipline,b.discipline)!};
  const valid=scan.id===origin.id ? originalGeometry : await geometry(db,scan);
  if (!valid({...pair,a:sides[0]!,b:sides[1]!})) return {...result,state:"unknown"};
  const match=scan.pairs.find(p=>pairKey(scan,p)===key);
  return match ? {...result,state:"present",distanceMm:Math.round(match.distance*100000)/100} : {...result,state:"clear"};
}

export function registerRouting(api:FastifyInstance, db:Db) {
  const path="/projects/:pid/ifc-scans/:sid";
  type Params={pid:string;sid:string};
  api.put<{Params:Params}>(path+"/routing",async req=>{
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    if (!ctx.a.isProjectAdmin) throw forbidden();
    const input=z.object({key:group,route:rule.nullable()}).parse(req.body);
    const id=z.string().uuid().parse(req.params.sid);
    await db.transaction(async tx=>{
      const {scan}=await readScan(tx,ctx,id,true);
      if (!scan.watchKey || scan.autoSourceId || scan.status!=="done") throw stale();
      validateGroup(scan,input.key,input.route);
      const routing={...scan.routing};
      if (input.route) {
        await validateAssignee(tx,ctx,input.route.assigneeUserId);
        routing[input.key]=input.route;
      } else delete routing[input.key];
      await tx.update(ifcScans).set({routing}).where(eq(ifcScans.id,id));
    });
    await audit(db,{projectId:ctx.a.project.id,userId:ctx.a.user.id,action:"ifc.routing",targetType:"ifc_scan",targetId:id,details:input});
    return {ok:true};
  });
  api.post<{Params:Params}>(path+"/assign",async req=>{
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    if (!ctx.a.isProjectAdmin) throw forbidden();
    return assign(db,ctx,z.string().uuid().parse(req.params.sid),manual.parse(req.body));
  });
  api.get<{Params:{pid:string;iid:string}}>("/projects/:pid/issues/:iid/ifc-check",async (req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await context(db,req.params.pid,req.user!);
    requireModule(ctx.a,"coordination");
    requireModule(ctx.a,"issues");
    return check(db,ctx,z.string().uuid().parse(req.params.iid));
  });
}
