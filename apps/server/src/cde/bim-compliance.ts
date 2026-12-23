import { and, asc, desc, eq, gt, inArray, isNull, sql, type SQLWrapper } from "drizzle-orm";
import { can, type BimComplianceDto, type BimComplianceRow } from "@sitekeep/shared";
import { ruleKey } from "../coordination/quality-followup.js";
import { isIfc } from "../coordination/service.js";
import { forbidden } from "../core/platform/http.js";
import { FolderTree, requireProjectAdmin, type ProjectAccess } from "../core/security/access.js";
import { viaOutsideConnection } from "../core/security/security-classes.js";
import type { Db } from "../db/index.js";
import {
  auditLog, costRecords, files, fileVersions, modelTimelines, qualityPolicies, qualityRuns,
  reviewFiles, reviews, workflowInstances,
} from "../db/schema.js";
import { projectModules } from "../projects/modules.js";
import { loadApprovedBimRules } from "./bim-documents.js";
import { violatesBimFile } from "./bim-policy.js";
import { cdeStateOf } from "./state.js";

type Row = BimComplianceRow;
const pageSize = 500;
const sampleLimit = 5;

function sample(row: Row, label: string) {
  if (row.samples.length < sampleLimit) row.samples.push(label.slice(0, 240));
}

function count(row: Row, pass: boolean | null, label: string) {
  if (pass === true) row.passed++;
  else if (pass === false) {
    if (!row.failed++) row.samples = []; // Replace missing-evidence examples with actual violations.
    sample(row, label);
  } else {
    row.unknown++;
    if (!row.failed) sample(row, label);
  }
}

const columns = {
  fileId: files.id, folderId: files.folderId, name: files.name, securityClass: files.securityClass,
  createdBy: files.createdBy, documentCode: files.documentCode, versionId: fileVersions.id,
  version: fileVersions.version, size: fileVersions.size, revisionCode: fileVersions.revisionCode,
  suitabilityCode: fileVersions.suitabilityCode,
};

/** Distinct pinned versions of running reviews can differ from the live versions. */
function filePage(db: Db, projectId: string, pinned: boolean, cursor?: string) {
  const active = db.select({ id: reviewFiles.fileVersionId }).from(reviewFiles)
    .innerJoin(reviews, eq(reviews.id, reviewFiles.reviewId))
    .innerJoin(workflowInstances, eq(workflowInstances.subjectId, reviews.id))
    .where(and(eq(reviews.projectId, projectId), eq(workflowInstances.projectId, projectId),
      eq(workflowInstances.subjectType, "review"), eq(workflowInstances.status, "running")));
  const key = pinned ? fileVersions.id : files.id;
  return db.select(columns).from(files).innerJoin(fileVersions, eq(files.id, fileVersions.fileId))
    .where(and(eq(files.projectId, projectId), isNull(files.deletedAt), cursor ? gt(key, cursor) : undefined,
      pinned ? inArray(fileVersions.id, active) : eq(files.currentVersion, fileVersions.version)))
    .orderBy(asc(key)).limit(pageSize);
}
type FileRow = Awaited<ReturnType<typeof filePage>>[number];
const label = (file: FileRow) => file.name + " V" + file.version;

async function admissions(db: Db, projectId: string, page: FileRow[]) {
  const events = await db.selectDistinctOn([auditLog.targetId], { id: auditLog.targetId, details: auditLog.details })
    .from(auditLog).where(and(eq(auditLog.projectId, projectId), eq(auditLog.targetType, "file"),
      eq(auditLog.action, "cde.transition"), inArray(auditLog.targetId, page.map(f => f.fileId))))
    .orderBy(auditLog.targetId, desc(auditLog.id));
  return new Map(events.map(event => [event.id, event.details]));
}

type ListStats = { total: number; passed: number; samples: string[] };
/** Expand large registers inside PostgreSQL. Keep prices, GUID arrays and all but five codes off the wire. */
function listStats(items: SQLWrapper, valid: SQLWrapper) {
  return sql<ListStats>`(select jsonb_build_object(
    'total', count(*), 'passed', count(*) filter (where ${valid}),
    'samples', coalesce((array_agg(entry->>'code') filter (where (${valid}) is not true))[1:5], '{}')
  ) from jsonb_array_elements(${items}) as entry)`;
}

function addList(rows: Row[], stats: ListStats, label: string) {
  for (const row of rows) {
    row.passed += stats.passed;
    row.failed += stats.total - stats.passed;
    for (const code of stats.samples) sample(row, label + " · " + code);
  }
}

async function timelines(db: Db, models: FileRow[], rows: Row[]) {
  const names = new Map(models.map(f => [f.versionId, label(f)]));
  const plans = await db.select({ id: modelTimelines.versionId,
    stats: listStats(modelTimelines.tasks, sql`jsonb_array_length(entry->'guids') > 0`),
  }).from(modelTimelines).where(inArray(modelTimelines.versionId, [...names.keys()]));
  for (const plan of plans) addList(rows, plan.stats, names.get(plan.id)!);
}

async function costs(db: Db, projectId: string, rows: Row[]) {
  let cursor = 0;
  while (true) {
    const page = await db.select({ number: costRecords.number,
      stats: listStats(sql`${costRecords.content}->'lines'`,
        sql`(entry->>'quantity')::numeric > 0 and (entry->>'rate')::numeric > 0`),
    }).from(costRecords).where(and(eq(costRecords.projectId, projectId), gt(costRecords.number, cursor)))
      .orderBy(costRecords.number).limit(pageSize);
    for (const record of page) {
      const name = "#" + record.number;
      if (record.stats.total) addList(rows, record.stats, name);
      else for (const row of rows) count(row, false, name); // An empty record also fails finalization.
    }
    if (page.length < pageSize) return;
    cursor = page.at(-1)!.number;
  }
}

async function closeout(db: Db, projectId: string, rows: Row[]) {
  const scope = and(eq(workflowInstances.projectId, projectId), eq(workflowInstances.subjectType, "review"));
  const [totals] = await db.select({ total: sql<number>`count(*)::int`,
    open: sql<number>`count(*) filter (where ${workflowInstances.status} = 'running')::int`,
  }).from(workflowInstances).where(scope);
  const pending = totals!.open ? await db.select({ number: reviews.number }).from(workflowInstances)
    .innerJoin(reviews, eq(workflowInstances.subjectId, reviews.id))
    .where(and(scope, eq(reviews.projectId, projectId), eq(workflowInstances.status, "running")))
    .orderBy(reviews.number).limit(sampleLimit) : [];
  for (const row of rows) {
    row.passed = totals!.total - totals!.open;
    row.failed = totals!.open;
    row.samples = pending.map(r => "#" + r.number);
  }
}

async function inspectFiles(db: Db, access: ProjectAccess, tree: FolderTree, rows: Row[], pinned: boolean) {
  const projectId = access.project.id;
  const scores = rows.filter(r => r.key === "ifcScore");
  const plans = rows.filter(r => r.key === "linkedTasks");
  const checks = rows.filter(r => r.key !== "ifcScore" && r.key !== "linkedTasks");
  const provenance = checks.some(r => r.key === "reviewOnly");
  const [policy] = scores.length ? await db.select({ revision: qualityPolicies.revision }).from(qualityPolicies)
    .where(eq(qualityPolicies.projectId, projectId)) : [];
  const revision = policy?.revision ?? 0;
  const signatures = new Map<string | null, string>();
  let cursor: string | undefined;
  while (true) {
    const batch = await filePage(db, projectId, pinned, cursor);
    const visible = batch.filter(file => {
      if (!tree.byId.has(file.folderId) || tree.fileRestricted(access.principal, file, "hideFromOthers")) return false;
      const permission = tree.permission(access.principal, file.folderId);
      return can(permission.level, "view") || (permission.canUpload && file.createdBy === access.user.id);
    });
    const events = provenance && visible.length ? await admissions(db, projectId, visible) : null;
    for (const file of visible) {
      const stage = cdeStateOf(tree, file.folderId);
      for (const row of checks) {
        if (!pinned && row.stage !== "upload" && row.stage !== stage) continue;
        if (row.key === "reviewOnly") {
          const event = events?.get(file.fileId);
          // Missing logs, or an admission of another version, cannot prove a violation or a pass.
          const known = event && event.versionId === file.versionId && event.toState === stage;
          count(row, known ? !!event.reviewId && (event.mode === "review" || event.mode === "auto") : null, label(file));
        } else count(row, !violatesBimFile(row, file), label(file));
      }
    }
    const models = (scores.length || plans.length) ? visible.filter(f => isIfc(f.name)) : [];
    if (models.length && plans.length) await timelines(db, models, plans);
    if (models.length && scores.length) {
      const runs = await db.select({ version: qualityRuns.versionId, file: qualityRuns.fileId,
        key: qualityRuns.ruleKey, score: qualityRuns.score }).from(qualityRuns)
        .where(and(eq(qualityRuns.revision, revision), inArray(qualityRuns.versionId, models.map(f => f.versionId))));
      const evidence = new Map(runs.map(r => [r.file + "/" + r.version + "/" + r.key, r.score]));
      for (const file of models) {
        const source = tree.namingStandardId(file.folderId);
        if (!signatures.has(source)) signatures.set(source, await ruleKey(db, { a: access, tree }, file.folderId, revision));
        const score = evidence.get(file.fileId + "/" + file.versionId + "/" + signatures.get(source));
        for (const row of scores) count(row, score === undefined ? null : score >= Number(row.value), label(file));
      }
    }
    if (batch.length < pageSize) return;
    cursor = pinned ? batch.at(-1)!.versionId : batch.at(-1)!.fileId;
  }
}

/** Compare the currently visible snapshot to approved clauses. Never infer historical violations. */
export async function loadBimCompliance(db: Db, access: ProjectAccess): Promise<BimComplianceDto> {
  requireProjectAdmin(access);
  if (viaOutsideConnection(access)) throw forbidden();
  const projectId = access.project.id;
  return db.transaction(async tx => {
    const checkedAt = new Date().toISOString();
    const documents = await loadApprovedBimRules(tx, projectId);
    const rows: Row[] = documents.flatMap(doc => doc.rules.map(rule => ({
      ...rule, kind: doc.kind, version: doc.version,
      sectionNumber: doc.sections.findIndex(s => s.id === rule.sectionId) + 1,
      passed: 0, failed: 0, unknown: 0, status: "empty" as const, samples: [],
    })));
    const coordination = projectModules(access.project).coordination;
    for (const row of rows) {
      if (row.key === "independentApproval") row.status = "event";
      if (!coordination && ["linkedTasks", "pricedLines", "ifcScore"].includes(row.key)) row.status = "unknown";
    }
    const active = rows.filter(r => r.status === "empty");
    const records = active.filter(r => r.stage === "cost");
    const reviews = active.filter(r => r.stage === "closeout");
    const pending = active.filter(r => r.stage === "review" && r.key !== "ifcScore");
    const current = active.filter(r => !["cost", "closeout", "review"].includes(r.stage) || r.key === "ifcScore");
    if (records.length) await costs(tx, projectId, records);
    if (reviews.length) await closeout(tx, projectId, reviews);
    if (pending.length || current.length) {
      const tree = await FolderTree.load(tx, projectId);
      if (pending.length) await inspectFiles(tx, access, tree, pending, true);
      if (current.length) await inspectFiles(tx, access, tree, current, false);
    }
    for (const row of active) {
      row.status = row.failed ? "fail" : row.unknown ? "unknown" : row.passed ? "pass" : "empty";
    }
    return { projectId, checkedAt, rows };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
