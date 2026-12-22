import { and, desc, eq, getTableColumns, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { IFC_DISCIPLINES, type IfcScanModel, type IfcScanPair, type IfcScanSummary } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, notFound } from "../../core/platform/http.js";
import { fileVersions, files, ifcScans } from "../../db/schema.js";
import { msg, currentLanguage } from "../../i18n/index.js";
import { renderStoredText, storedText } from "../../jobs/job-text.js";
import { wasmDir } from "../../jobs/queue.js";
import type { ClashElementOut, ClashOut } from "../../jobs/clash-worker.js";
import { requireModule } from "../../projects/modules.js";
import { isIfc, runWorker } from "../service.js";
import { context, fileVisible, type Ctx } from "./coordination.js";

const request = z.object({
  models: z.array(z.object({ versionId: z.string().uuid(), discipline: z.enum(IFC_DISCIPLINES) })).min(2).max(12),
  type: z.enum(["hard", "clearance"]),
  toleranceMm: z.number().finite().min(0).max(10000),
}).refine((r) => r.type === "hard" || r.toleranceMm > 0);

type Row = typeof ifcScans.$inferSelect;
type Output = { elements: Record<number, ClashElementOut>; clashes: ClashOut[] };
const limits = { maxElements: 100000, maxTriangles: 5000000, maxCandidatePairs: 500000, maxClashes: 5000, timeoutMs: 300000 };

function summary(r: Omit<Row, "pairs">): IfcScanSummary {
  return {
    id: r.id, models: r.models, type: r.type, toleranceMm: r.toleranceMm, count: r.count,
    status: r.status, error: renderStoredText(r.error, currentLanguage()), createdAt: r.createdAt.toISOString(),
  };
}

export async function ifcScanRoutes(api: FastifyInstance, { db, storage, jobs }: AppDeps) {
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
        return runWorker<Output>("clash-worker", {
          wasmDir: wasmDir(), models, type: row.type, tolerance: row.toleranceMm / 1000, limits, crossFileOnly: true,
        }, limits.timeoutMs, storedText("jobs:clash.timeLimit", { minutes: 5 }));
      }
      const result = await compute(scan);
      const pairs: IfcScanPair[] = result.clashes.map(({ a, b, point, distance }) => ({
        a: result.elements[a]!, b: result.elements[b]!, point, distance,
      }));
      await db.update(ifcScans).set({ status: "done", pairs, count: pairs.length }).where(where);
    } catch (e) {
      // Raw storage and parser errors can contain private server paths.
      const error = e instanceof Error && /^\u2063(?:clash\.(?!failed)|jobs:clash\.timeLimit|coordination:errors\.versionNotFound)/.test(e.message)
        ? e.message : storedText("coordination:errors.scanFailed");
      await db.update(ifcScans).set({ status: "failed", error }).where(where);
      throw e;
    }
  });

  api.post<Project>(path, async (req) => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const projectId = ctx.a.project.id;
    const body = request.parse(req.body);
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
    const versions = await sources(ctx.a.project.id, [...new Set(rows.flatMap((r) => r.models.map((m) => m.versionId)))], ctx);
    return rows.filter((row) => row.models.every((m) => versions.has(m.versionId))).map(summary);
  });

  api.get<{ Params: { pid: string; sid: string } }>(path + "/:sid", async (req) => {
    const ctx = await context(db, req.params.pid, req.user!);
    requireModule(ctx.a, "coordination");
    const id = z.string().uuid().parse(req.params.sid);
    const [row] = await db.select().from(ifcScans).where(and(eq(ifcScans.projectId, ctx.a.project.id), eq(ifcScans.id, id)));
    if (!row) throw notFound(msg("coordination:entities.ifcScan"));
    const versions = await sources(ctx.a.project.id, row.models.map((m) => m.versionId), ctx);
    if (!row.models.every((m) => versions.has(m.versionId))) throw notFound(msg("coordination:entities.ifcScan"));
    return { ...summary(row), pairs: row.pairs };
  });
}
