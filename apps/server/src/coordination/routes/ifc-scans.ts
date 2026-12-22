import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { IFC_DISCIPLINES, ifcRule, disciplinePair, pairLimit, type IfcScanModel, type IfcScanPair, type IfcScanSummary } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { userNames } from "../../core/security/access.js";
import { projectCompanyIds } from "../../projects/companies.js";
import { consultCli } from "../../modules/documents/cli-access.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/platform/http.js";
import { fileVersions, files, ifcScans, ifcGeometry, ifcDecisions, projects, users } from "../../db/schema.js";
import { msg, currentLanguage } from "../../i18n/index.js";
import { renderStoredText, storedText } from "../../jobs/job-text.js";
import { wasmDir } from "../../jobs/queue.js";
import type { ClashElementOut, ClashOut } from "../../jobs/clash-worker.js";
import { projectModules, requireModule } from "../../projects/modules.js";
import { isIfc, runWorker } from "../service.js";
import { registerRouting, routeNewClashes } from "./ifc-routing.js";
import { context, fileVisible, type Ctx } from "./coordination.js";

const request = z.object({
  models: z.array(z.object({ versionId: z.string().uuid(), discipline: z.enum(IFC_DISCIPLINES), companyId: z.string().uuid().optional() })).min(2).max(12),
  matrix: z.record(z.string().max(12), z.number().finite().min(0).max(10000).nullable()).default({}),
  type: z.enum(["hard", "clearance"]),
  toleranceMm: z.number().finite().min(0).max(10000),
}).refine(r => {
  const keys = new Set(r.models.flatMap((a, i) => r.models.slice(i + 1).map(b => disciplinePair(a.discipline, b.discipline))));
  return (r.type === "hard" || r.toleranceMm > 0)
    && Object.entries(r.matrix).every(([k, v]) => keys.has(k) && (v === null || r.type === "hard" || v > 0))
    && [...keys].some(k => r.matrix[k] !== null);
});

type Row = typeof ifcScans.$inferSelect;
type Output = { geometry:Record<string,string>[]; elementCounts: number[]; elements: Record<number, ClashElementOut>; clashes: ClashOut[] };
const limits = { maxElements: 100000, maxTriangles: 5000000, maxCandidatePairs: 500000, maxClashes: 5000, timeoutMs: 300000 };

function summary(r: Omit<Row, "pairs">): IfcScanSummary {
  return {
    matrix: r.matrix, watching: !!r.watchKey, autoSourceId: r.autoSourceId,
    id: r.id, models: r.models, type: r.type, toleranceMm: r.toleranceMm, count: r.count,
    status: r.status, error: renderStoredText(r.error, currentLanguage()), createdAt: r.createdAt.toISOString(),
  };
}

export async function ifcScanRoutes(api: FastifyInstance, { db, storage, jobs }: AppDeps) {
  registerRouting(api,db);
  const path = "/projects/:pid/ifc-scans";
  type Project = { Params: { pid: string } };

  async function sources(projectId: string, ids: string[], ctx?: Ctx) {
    const data = ids.length ? await db.select({ file: files, id: fileVersions.id, version: fileVersions.version, key: fileVersions.storageKey })
      .from(fileVersions).innerJoin(files, eq(fileVersions.fileId, files.id))
      .where(and(eq(files.projectId, projectId), isNull(files.deletedAt), inArray(fileVersions.id, ids))) : [];
    return new Map(data.filter((r) => !ctx || fileVisible(ctx, r.file)).map((r) => [r.id, r]));
  }

  jobs.register("nni_ifc_scan", async (job) => {
    const where = eq(ifcScans.id, String(job.payload.scanId));
    const [scan] = await db.update(ifcScans).set({ status: "running", error: null }).where(where).returning();
    if (!scan) return;
    try {
      const versions = await sources(scan.projectId, scan.models.map((m) => m.versionId));
      // Keep every local copy alive until the worker finishes, including on remote storage.
      const paths: string[] = [];
      async function compute(row: Row): Promise<Output> {
        const next = row.models[paths.length];
        if (next) {
          const source = versions.get(next.versionId);
          if (!source || source.file.id !== next.fileId) throw new Error(storedText("coordination:errors.versionNotFound"));
          return storage.withLocalCopy(source.key, (local) => {
            paths.push(local);
            return compute(row);
          });
        }
        const all = { classes: [], property: null };
        const models = row.models.map(({ versionId, fileId }, i) => ({ versionId, fileId, path: paths[i], selA: all, selB: all }));
        const limitsByModel = row.models.map(a => row.models.map(b => {
          const mm = pairLimit(row, a.discipline, b.discipline);
          return mm === null || a.fileId === b.fileId ? null : mm / 1000;
        }));
        const tolerance = Math.max(...limitsByModel.flat().map(n => n ?? 0));
        return runWorker<Output>("clash-worker", {
          wasmDir: wasmDir(), models, type: row.type, tolerance, limitsByModel, limits, crossFileOnly: true,
        }, limits.timeoutMs, storedText("jobs:clash.timeLimit", { minutes: 5 }));
      }
      const result = await compute(scan);
      const pairs: IfcScanPair[] = result.clashes.map(({ a, b, point, distance }) => ({
        a: result.elements[a]!, b: result.elements[b]!, point, distance,
      }));
      const models = scan.models.map((m, i) => ({ ...m, elementCount: result.elementCounts[i] }));
      await db.transaction(async tx => {
        await tx.insert(ifcGeometry).values(models.map((m,i)=>({
          versionId:m.versionId, classes:result.geometry[i]!,
        }))).onConflictDoNothing();
        await tx.update(ifcScans).set({ status: "done", pairs, count: pairs.length, models }).where(where);
      });
    } catch (e) {
      // Raw storage and parser errors can contain private server paths.
      const error = e instanceof Error && /^\u2063(?:clash\.(?!failed)|jobs:clash\.timeLimit|coordination:errors\.versionNotFound)/.test(e.message)
        ? e.message : storedText("coordination:errors.scanFailed");
      await db.update(ifcScans).set({ status: "failed", error }).where(where);
      throw e;
    }
    // Failure to assign cannot invalidate a completed geometry report.
    if (scan.autoSourceId) await routeNewClashes(db,scan);
  });

  async function latest(row: Omit<Row, "pairs">, ctx: Ctx) {
    const rows = await db.select({ file: files, versionId: fileVersions.id })
      .from(files).innerJoin(fileVersions, and(eq(files.id, fileVersions.fileId), eq(files.currentVersion, fileVersions.version)))
      .where(and(eq(files.projectId, row.projectId), isNull(files.deletedAt), inArray(files.id, row.models.map(m => m.fileId))));
    if (rows.length !== row.models.length || rows.some(r => !isIfc(r.file.name) || !fileVisible(ctx, r.file))) return null;
    return row.models.map(m => {
      const r = rows.find(v => v.file.id === m.fileId)!;
      return { ...m, elementCount: undefined, versionId: r.versionId, fileName: r.file.name, version: r.file.currentVersion };
    });
  }

  api.patch<{ Params: { pid: string; sid: string } }>(path + "/:sid/watch", async req => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    if (!ctx.a.isProjectAdmin) throw forbidden();
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    const id = z.string().uuid().parse(req.params.sid);
    const projectId = ctx.a.project.id;
    await db.transaction(async tx => {
      const [row] = await tx.select().from(ifcScans).where(and(eq(ifcScans.projectId, projectId), eq(ifcScans.id, id))).for("update");
      if (!row) throw notFound(msg("coordination:entities.ifcScan"));
      const versions = await tx.select({ file: files, id: fileVersions.id })
        .from(files).innerJoin(fileVersions, eq(files.id, fileVersions.fileId))
        .where(and(eq(files.projectId, projectId), isNull(files.deletedAt), inArray(fileVersions.id, row.models.map(m => m.versionId))));
      if (versions.length !== row.models.length || versions.some(v => !fileVisible(ctx, v.file))) throw notFound(msg("coordination:entities.ifcScan"));
      if (enabled && (row.status !== "done" || row.autoSourceId || row.models.some(m => !versions.some(v => v.id === m.versionId && v.file.currentVersion === m.version))))
        throw conflict(msg("coordination:errors.ifcStale"));
      // Serialize changes for this project so only one root can own the same rule.
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
      const watchKey = enabled ? ifcRule(row) : null;
      if (watchKey) {
        const [other] = await tx.select({ id: ifcScans.id }).from(ifcScans)
          .where(and(eq(ifcScans.projectId, projectId), eq(ifcScans.watchKey, watchKey)));
        if (other && other.id !== id) throw conflict(msg("coordination:errors.ifcWatching"));
      }
      await tx.update(ifcScans).set({ watchKey, watchUserId: enabled ? ctx.a.user.id : null, ...(!enabled && {routing:{}}) }).where(eq(ifcScans.id, id));
    });
    await audit(db, { projectId, userId: ctx.a.user.id, action: "ifc.watch", targetType: "ifc_scan", targetId: id, details: { enabled } });
    return { enabled };
  });

  // Index callbacks can be repeated and may arrive out of order after parallel uploads.
  jobs.onIndexSaved(async versionId => {
    const [source] = await db.select({ projectId: files.projectId, fileId: files.id })
      .from(files).innerJoin(fileVersions, eq(fileVersions.fileId, files.id))
      .where(and(eq(fileVersions.id, versionId), eq(files.currentVersion, fileVersions.version), isNull(files.deletedAt)));
    if (!source) return;
    const { pairs: _pairs, ...fields } = getTableColumns(ifcScans);
    const roots = await db.select(fields).from(ifcScans)
      .where(and(eq(ifcScans.projectId, source.projectId), isNotNull(ifcScans.watchKey)));
    for (const root of roots) {
      if (!root.watchUserId || !root.models.some(m => m.fileId === source.fileId && m.versionId !== versionId)) continue;
      const [owner] = await db.select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, companyId: users.companyId }).from(users).where(and(eq(users.id, root.watchUserId), eq(users.disabled, false)));
      if (!owner) continue;
      const ctx = await context(db, root.projectId, owner).catch(() => null);
      if (!ctx?.a.isProjectAdmin || !projectModules(ctx.a.project).coordination) continue;
      const models = await latest(root, ctx);
      if (!models || !models.some(m => m.versionId === versionId)) continue;
      const autoKey = [root.id, ...models.map(m => m.versionId).sort()].join("/");
      const next = await db.transaction(async tx => {
        const [enabled] = await tx.select({ id: ifcScans.id, routing: ifcScans.routing }).from(ifcScans)
          .where(and(eq(ifcScans.id, root.id), eq(ifcScans.watchUserId, owner.id), isNotNull(ifcScans.watchKey))).for("update");
        if (!enabled) return null;
        const [inserted] = await tx.insert(ifcScans).values({
          projectId: root.projectId, createdBy: owner.id, autoSourceId: root.id, autoKey, routing:enabled.routing,
          type: root.type, toleranceMm: root.toleranceMm, matrix: root.matrix, models,
        }).onConflictDoNothing().returning({ id: ifcScans.id });
        return inserted;
      });
      if (!next) continue;
      try {
        await jobs.enqueue("nni_ifc_scan", { scanId: next.id });
      } catch (e) {
        await db.delete(ifcScans).where(eq(ifcScans.id, next.id));
        throw e;
      }
      await audit(db, { projectId: root.projectId, userId: owner.id, action: "ifc.auto_scan", targetType: "ifc_scan",
        targetId: next.id, details: { source: root.id, versionId } });
    }
  });

  api.post<Project>(path, async (req) => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const projectId = ctx.a.project.id;
    const body = request.parse(req.body);
    if (body.models.some(m => m.companyId)) {
      const permitted = await projectCompanyIds(db, projectId);
      if (body.models.some(m => m.companyId && !permitted.has(m.companyId))) throw badRequest(msg("projects:errors.companyNotInProject"));
    }
    const versions = await sources(projectId, body.models.map((m) => m.versionId), ctx);
    const models: IfcScanModel[] = body.models.map((m) => {
      const v = versions.get(m.versionId);
      if (!v) throw notFound(msg("coordination:entities.file"));
      if (!isIfc(v.file.name)) throw badRequest(msg("coordination:errors.notIfcFile", { name: v.file.name }));
      return { ...m, fileId: v.file.id, fileName: v.file.name, version: v.version };
    });
    if (new Set(models.map((m) => m.fileId)).size !== models.length) throw badRequest(msg("coordination:errors.distinctIfc"));
    const [row] = await db.insert(ifcScans).values({ ...body, models, projectId, createdBy: ctx.a.user.id }).returning();
    try {
      await jobs.enqueue("nni_ifc_scan", { scanId: row!.id });
    } catch (e) {
      await db.delete(ifcScans).where(eq(ifcScans.id, row!.id));
      throw e;
    }
    await audit(db, { projectId, userId: ctx.a.user.id, action: "ifc.scan", targetType: "ifc_scan", targetId: row!.id, details: body });
    return summary(row!);
  });

  api.get<Project>(path, async (req) => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const { pairs: _pairs, ...columns } = getTableColumns(ifcScans);
    const rows = await db.select(columns).from(ifcScans).where(eq(ifcScans.projectId, ctx.a.project.id)).orderBy(desc(ifcScans.createdAt)).limit(100);
    // Monitored roots must remain reachable even after their 100th subsequent run.
    if (rows.length === 100) {
      const active = await db.select(columns).from(ifcScans)
        .where(and(eq(ifcScans.projectId, ctx.a.project.id), isNotNull(ifcScans.watchKey)));
      rows.push(...active.filter(root => !rows.some(r => r.id === root.id)));
    }
    const versions = await sources(ctx.a.project.id, [...new Set(rows.flatMap((r) => r.models.map((m) => m.versionId)))], ctx);
    return rows.filter((row) => row.models.every((m) => versions.has(m.versionId))).map(summary);
  });

  type PairParams = { Params: { pid: string; sid: string; index: string } };
  async function pairAt(ctx: Ctx, sid: string, index: string) {
    const id = z.string().uuid().parse(sid);
    const pairIndex = z.coerce.number().int().nonnegative().parse(index);
    const [row] = await db.select().from(ifcScans).where(and(eq(ifcScans.projectId, ctx.a.project.id), eq(ifcScans.id, id)));
    const pair = row?.pairs[pairIndex];
    if (!row || row.status !== "done" || !pair) throw notFound(msg("coordination:entities.ifcScan"));
    const versions = await sources(ctx.a.project.id, row.models.map(m => m.versionId), ctx);
    if (!row.models.every(m => versions.has(m.versionId))) throw notFound(msg("coordination:entities.ifcScan"));
    return { row, pair, pairIndex, versions };
  }

  api.post<PairParams>(path + "/:sid/pairs/:index/decision", async req => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const { row, pairIndex } = await pairAt(ctx, req.params.sid, req.params.index);
    if (!ctx.a.isProjectAdmin) throw forbidden();
    const input = z.object({
      status: z.enum(["accepted", "excluded", "open"]), reason: z.string().trim().min(1).max(500),
      revision: z.number().int().nonnegative(),
    }).parse(req.body);
    const revision = input.revision + 1;
    await db.transaction(async tx => {
      await tx.select({ id: ifcScans.id }).from(ifcScans).where(eq(ifcScans.id, row.id)).for("update");
      const [last] = await tx.select({ revision: ifcDecisions.revision }).from(ifcDecisions)
        .where(and(eq(ifcDecisions.scanId, row.id), eq(ifcDecisions.pairIndex, pairIndex)))
        .orderBy(desc(ifcDecisions.revision)).limit(1);
      if ((last?.revision ?? 0) !== input.revision) throw conflict(msg("coordination:errors.decisionStale"));
      await tx.insert(ifcDecisions).values({ scanId: row.id, pairIndex, revision,
        authorId: ctx.a.user.id, status: input.status, reason: input.reason });
    });
    await audit(db, { projectId: row.projectId, userId: ctx.a.user.id, action: "ifc.decision",
      targetType: "ifc_scan", targetId: row.id, details: { pairIndex, revision, status: input.status } });
    return { revision };
  });

  api.post<PairParams>(path + "/:sid/pairs/:index/analyze", async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const { row, pair, versions, pairIndex } = await pairAt(ctx, req.params.sid, req.params.index);
    const { provider, confirmation } = z.object({
      provider: z.enum(["codex","claude"]), confirmation: z.string().max(128).optional(),
    }).parse(req.body);
    const limit = pairLimit(row, row.models[pair.a.model]!.discipline, row.models[pair.b.model]!.discipline);
    const hits = [pair.a, pair.b].map(side => {
      const m = row.models[side.model]!;
      const { file } = versions.get(m.versionId)!;
      const snippet = JSON.stringify({ discipline: m.discipline, class: side.ifcClass, element: side.name?.slice(0,180),
        level: side.storey?.slice(0,100), system: side.system?.slice(0,100), version: m.version, mode: row.type,
        toleranceMm: limit, signedGapMm: Math.round(pair.distance * 100000) / 100 });
      return { id: row.id + "/" + pairIndex + "/" + m.versionId, folderId: file.folderId, currentVersion: m.version,
        securityClass: file.securityClass, snippet };
    });
    // Pair metrics describe both files. A restriction on either file blocks the whole comparison.
    if (hits.some(h => ctx.tree.fileClass(h).restrictOutbound)) return { state: "blocked" };
    const question = "Phân tích va chạm IFC này. Phân biệt số liệu với giả thuyết nguyên nhân, đề xuất cách phối hợp và bước kiểm tra lại. Khoảng cách âm là độ xuyên ước tính.";
    return consultCli(db, req, ctx.a, provider, question, hits, confirmation, { task: "report", previous: [] });
  });

  api.get<{ Params: { pid: string; sid: string } }>(path + "/:sid", async (req) => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const id = z.string().uuid().parse(req.params.sid);
    const [row] = await db.select().from(ifcScans).where(and(eq(ifcScans.projectId, ctx.a.project.id), eq(ifcScans.id, id)));
    if (!row) throw notFound(msg("coordination:entities.ifcScan"));
    const versions = await sources(ctx.a.project.id, row.models.map((m) => m.versionId), ctx);
    if (!row.models.every((m) => versions.has(m.versionId))) throw notFound(msg("coordination:entities.ifcScan"));
    const history = await db.select().from(ifcDecisions).where(eq(ifcDecisions.scanId, id))
      .orderBy(asc(ifcDecisions.pairIndex), asc(ifcDecisions.revision));
    const authors = await userNames(db, history.map(d => d.authorId));
    const decisions = history.map(({ pairIndex, revision, status, reason, createdAt, authorId }) => ({
      pairIndex, revision, status, reason, createdAt: createdAt.toISOString(), author: authorId ? authors.get(authorId) ?? null : null,
    }));
    const current = row.models.every(m=>versions.get(m.versionId)?.file.currentVersion===m.version);
    return { ...summary(row), canWatch: ctx.a.isProjectAdmin, pairs: row.pairs, decisions, current,
      routing: ctx.a.isProjectAdmin ? row.routing : undefined, dispatch:row.dispatch };
  });
}
