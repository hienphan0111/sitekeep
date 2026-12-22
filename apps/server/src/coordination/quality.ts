import { eq } from "drizzle-orm";
import { qualityCodes, validateName, type ModelQuality, type QualityResult, type QualityRules } from "@sitekeep/shared";
import type { FolderTree } from "../core/security/access.js";
import type { Db } from "../db/index.js";
import { qualityPolicies, type files, type fileVersions } from "../db/schema.js";
import { DEFAULT_LANGUAGE, tFor } from "../i18n/index.js";
import { wasmDir, type JobQueue } from "../jobs/queue.js";
import { standardForFolder } from "../modules/documents/naming-routes.js";
import { isIfc, runWorker } from "./service.js";

const defaults: QualityRules = {
  minimum: 0, requirements: [], classification: false, grids: [], elevations: [], origin: null, angle: null, toleranceMm: 5,
};
export type Source = { files: typeof files.$inferSelect; file_versions: typeof fileVersions.$inferSelect };
type Deps = { db: Db; jobs: JobQueue; lang?: string };

export async function qualityPolicy(db: Db, projectId: string) {
  const [row] = await db.select().from(qualityPolicies).where(eq(qualityPolicies.projectId, projectId));
  return { rules: row?.rules ?? defaults, revision: row?.revision ?? 0 };
}

// Bound concurrent readers and reuse immutable geometry between preview and submission.
// Access checks and folder-specific naming checks always run outside this cache.
type Inspection = QualityResult & { identities: Map<string,string> };
type Cache = { active: number; entries: Map<string, { until: number; value: Promise<Inspection> }> };
const caches = new WeakMap<JobQueue,Cache>();
function inspect(jobs: JobQueue, source: Source, rules: QualityRules) {
  if (!caches.has(jobs)) caches.set(jobs, { active: 0, entries: new Map() });
  const cache = caches.get(jobs)!;
  const version = source.file_versions;
  const key = JSON.stringify([version.id,version.storageKey,rules]);
  const hit = cache.entries.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  if (cache.active >= 2) throw Error("busy");
  cache.active++;
  const value = jobs.withLocalCopy(version.storageKey, path =>
    runWorker<Inspection>("quality-worker",{ path, rules, wasmDir: wasmDir() },120000,"timeout")
  ).catch(e => { cache.entries.delete(key); throw e; }).finally(()=>{ cache.active--; });
  if (cache.entries.size >= 24) cache.entries.delete(cache.entries.keys().next().value!);
  cache.entries.set(key,{ until:Date.now()+300000, value });
  return value;
}

export async function qualityReport(ctx: Deps, tree: FolderTree, source: Source, rules: QualityRules, identify?: (ids: Map<string,string>) => void): Promise<ModelQuality> {
  const file = source.files;
  const standard = await standardForFolder(ctx.db, tree, file.folderId);
  const { identities, ...result } = await inspect(ctx.jobs, source, rules);
  identify?.(identities);
  const validation = standard ? validateName(standard,file.name,ctx.lang ?? DEFAULT_LANGUAGE) : null;
  const checks = { ...result.checks, naming: { total: validation ? 1 : 0, failed: validation && !validation.ok ? 1 : 0 } };
  const issues = validation && !validation.ok ? [
    { code:"naming" as const, detail:validation.errors.join(" "), expressId:0, kind:"", guid:"" },...result.issues,
  ] : result.issues;
  const groups = qualityCodes.map(k=>checks[k]).filter(c=>c.total>0);
  const score = Math.floor(100 * groups.reduce((sum,c)=>sum+(c.total-c.failed)/c.total,0) / groups.length);
  return { ...result, checks, issues, score, rules, fileName:file.name, versionId:source.file_versions.id,
    version:source.file_versions.version, standard:standard?.name ?? null };
}

/** Shared by preview, manual and automatic review starts, and adding files to a running review. */
export async function qualityProblems(ctx: Deps, projectId: string, tree: FolderTree, rows: Source[]) {
  const models = rows.filter(r=>isIfc(r.files.name));
  if (!models.length) return [];
  const policy = await qualityPolicy(ctx.db,projectId);
  if (!policy.rules.minimum) return [];
  const problems: string[] = [];
  const t = tFor(ctx.lang ?? DEFAULT_LANGUAGE);
  for (const row of models) {
    const name = row.files.name + " V" + row.file_versions.version;
    try {
      const result = await qualityReport(ctx,tree,row,policy.rules);
      if (result.score < policy.rules.minimum) problems.push(t("coordination:errors.qualityBelow", {
        name, score: result.score, minimum: policy.rules.minimum,
      }));
    } catch {
      problems.push(t("coordination:errors.qualityFailed", { name }));
      break;
    }
  }
  if ((await qualityPolicy(ctx.db,projectId)).revision !== policy.revision) problems.push(t("coordination:errors.qualityStale"));
  return problems;
}
