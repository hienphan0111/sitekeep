import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BimRule, TimelineTask } from "@sitekeep/shared";
import { loadBimCompliance } from "../../src/cde/bim-compliance.js";
import { recordTransition } from "../../src/cde/events.js";
import { ruleKey } from "../../src/coordination/quality-followup.js";
import { FolderTree, projectAccess, type AuthUser, type ProjectAccess } from "../../src/core/security/access.js";
import { openDb, type Db, type DbHandle } from "../../src/db/index.js";
import {
  bimDocuments, costRecords, files, fileVersions, folders, modelTimelines, projectCdeSettings, projectRoles,
  projects, qualityRuns, reviewFiles, reviews, users, workflowInstances,
} from "../../src/db/schema.js";

let handle: DbHandle;
let db: Db;
let user: AuthUser;
let author: AuthUser;

beforeAll(async () => {
  handle = await openDb("memory://");
  db = handle.db;
  const [admin] = await db.insert(users).values({
    email: "manager@example.test", name: "Manager", isAdmin: true, passwordHash: "-",
  }).returning();
  user = admin!;
  const [editor] = await db.insert(users).values({
    email: "author@example.test", name: "Author", passwordHash: "-",
  }).returning();
  author = editor!;
});
afterAll(async () => { await handle?.close(); });

function rule(stage: BimRule["stage"], key: BimRule["key"], value = ""): BimRule {
  return { stage, key, value, sectionId: "policy" };
}

async function fixture(rules: BimRule[]) {
  const id = randomUUID();
  await db.insert(projects).values({ id, code: id, name: "Project" });
  const access = await projectAccess(db, id, user);
  const folderId = randomUUID();
  await db.insert(folders).values({ id: folderId, projectId: id, name: "Published", state: "published" });
  const doc = {
    projectId: id, kind: "BEP" as const, title: "Internal", authorId: author.id, authorName: author.name, rules,
    sections: [{ id: "title", title: "Title", body: "Private" }, { id: "policy", title: "Rules", body: "Private" }],
  };
  const decision = { submittedAt: new Date(), submittedBy: author.id, decidedAt: new Date(), decidedBy: user.id, decisionName: user.name };
  await db.insert(bimDocuments).values([
    { ...doc, ...decision, status: "approved", version: 2 },
    { ...doc, ...decision, status: "superseded", version: 1, rules: [rule("upload", "documentCode")] },
    { ...doc, status: "draft", version: 3, rules: [rule("upload", "revision")] },
  ]);
  return { id, folderId, access, report: () => loadBimCompliance(db, access) };
}

async function file(projectId: string, folderId: string, name: string, currentVersion = 1) {
  const [item] = await db.insert(files).values({ projectId, folderId, name, currentVersion }).returning();
  const versions = await db.insert(fileVersions).values(Array.from({ length: currentVersion }, (_, index) => ({
    version: index + 1, fileId: item!.id, size: 1048576 + index, sha256: "a".repeat(64),
    storageKey: randomUUID(), revisionCode: index ? "P02" : null, suitabilityCode: "S0",
  }))).returning();
  return { fileId: item!.id, versionId: versions[currentVersion - 1]!.id, first: versions[0]!.id };
}

it("excludes drafts and superseded text, requires an internal project admin and never reports empty as passing", async () => {
  const { report, access } = await fixture([rule("approval", "independentApproval"), rule("review", "revision")]);
  const reader: ProjectAccess = { ...access, isProjectAdmin: false };
  await expect(loadBimCompliance(db, reader)).rejects.toMatchObject({ status: 403 });
  const token = { id: "external", kind: "api", scope: "read", projectIds: null } as const;
  await expect(loadBimCompliance(db, { ...access, user: { ...user, token } })).rejects.toMatchObject({ status: 403 });
  const result = await report();
  expect(result.rows).toMatchObject([
    { version: 2, sectionNumber: 2, kind: "BEP", key: "independentApproval", status: "event", passed: 0, failed: 0 },
    { version: 2, key: "revision", status: "empty", passed: 0, failed: 0 },
  ]);
  expect(JSON.stringify(result)).not.toContain("Private");
  expect((await (await fixture([])).report()).rows).toEqual([]);
});

it("matches inherited CDE states, the current version, and transition evidence for that exact version", async () => {
  const { id, folderId, report } = await fixture([
    rule("published", "revision"), rule("published", "reviewOnly"), rule("published", "maxSizeMb", "1"),
    rule("upload", "allowedExtensions", "pdf"), rule("archived", "suitability"),
  ]);
  const child = randomUUID();
  await db.insert(folders).values({ id: child, projectId: id, parentId: folderId, name: "A" });
  const v = await file(id, child, "A.PDF", 2);
  const event = { projectId: id, fileId: v.fileId, userId: user.id, fromFolderId: null, toFolderId: child,
    fromState: null, toState: "published" as const, reviewId: randomUUID() };
  await recordTransition(db, { ...event, mode: "review", versionId: v.first });
  expect((await report()).rows).toMatchObject([
    { status: "pass", passed: 1 }, { status: "unknown", unknown: 1 }, { status: "fail", failed: 1 },
    { status: "pass", passed: 1 }, { status: "empty" },
  ]);
  await recordTransition(db, { ...event, mode: "review", versionId: v.versionId });
  expect((await report()).rows[1]).toMatchObject({ status: "pass", passed: 1 });
  await recordTransition(db, { ...event, mode: "direct", reviewId: null, versionId: v.versionId });
  expect((await report()).rows[1]).toMatchObject({ status: "fail", failed: 1 });
});

it("filters deleted files, inaccessible team WIP and other projects before counting and bounding samples", async () => {
  const { id, folderId, report } = await fixture([rule("upload", "documentCode")]);
  const other = await fixture([]);
  await file(other.id, other.folderId, "other.pdf");
  const gone = await file(id, folderId, "deleted.pdf");
  await db.update(files).set({ deletedAt: new Date() }).where(eq(files.id, gone.fileId));
  const [team] = await db.insert(projectRoles).values({ projectId: id, name: "Design", kind: "task_team" }).returning();
  const [wip] = await db.insert(folders).values({
    projectId: id, name: "Design", state: "wip", ownerTeamId: team!.id,
  }).returning();
  await db.insert(projectCdeSettings).values({ projectId: id, wipPolicy: "team_only", adminSeesWip: false });
  await file(id, wip!.id, "hidden.pdf");
  for (let i = 0; i < 8; i++) await file(id, folderId, "visible-" + i + ".pdf");
  const [row] = (await report()).rows;
  expect(row).toMatchObject({ status: "fail", failed: 8, passed: 0 });
  expect(row!.samples).toHaveLength(5);
  expect(row!.samples.every(name => name.startsWith("visible-"))).toBe(true);
});

it("uses pinned versions for open reviews, then removes the pins from scope when the review ends", async () => {
  const { id, folderId, report } = await fixture([rule("review", "revision"), rule("closeout", "noOpenReviews")]);
  const v = await file(id, folderId, "A.pdf", 2);
  const [review] = await db.insert(reviews).values({ projectId: id, number: 7, name: "Review", createdBy: user.id }).returning();
  const [instance] = await db.insert(workflowInstances).values({
    projectId: id, kind: "review", subjectType: "review", subjectId: review!.id, startedBy: user.id,
    template: { templateId: null, name: "Test", steps: [], finalOutcomes: {} },
  }).returning();
  await db.insert(reviewFiles).values({ reviewId: review!.id, sourceFolderId: folderId, fileId: v.fileId, fileVersionId: v.first });
  expect((await report()).rows).toMatchObject([{ status: "fail", failed: 1 }, { status: "fail", failed: 1 }]);
  await db.update(workflowInstances).set({ status: "completed" }).where(eq(workflowInstances.id, instance!.id));
  expect((await report()).rows).toMatchObject([{ status: "empty" }, { status: "pass", passed: 1 }]);
});

it("ignores stale IFC evidence, evaluates each active threshold and separates untested models", async () => {
  const { id, folderId, access, report } = await fixture([rule("review", "ifcScore", "90")]);
  const v = await file(id, folderId, "A.ifc", 2);
  await file(id, folderId, "B.ifc");
  await file(id, folderId, "C.pdf");
  const signature = await ruleKey(db, { a: access, tree: await FolderTree.load(db, id) }, folderId, 0);
  const run = { fileId: v.fileId, versionId: v.versionId, ruleKey: signature, version: 2,
    revision: 0, score: 90, automatic: false, findings: [], count: 0 };
  await db.insert(qualityRuns).values([{ ...run, version: 1, versionId: v.first }, { ...run, ruleKey: "stale" }]);
  expect((await report()).rows[0]).toMatchObject({ status: "unknown", unknown: 2, passed: 0 });
  await db.insert(qualityRuns).values(run);
  expect((await report()).rows[0]).toMatchObject({ status: "unknown", unknown: 1, passed: 1 });
  await db.update(qualityRuns).set({ score: 89 }).where(eq(qualityRuns.fileId, v.fileId));
  const [row] = (await report()).rows;
  expect(row).toMatchObject({ status: "fail", unknown: 1, failed: 1, passed: 0 });
  expect(row!.samples).toHaveLength(1);
  expect(row!.samples[0]).toContain("A.ifc");
});

it("counts tasks on current models and checks each cost line without returning prices", async () => {
  const { id, folderId, report } = await fixture([
    rule("timeline", "linkedTasks"), rule("cost", "pricedLines"), rule("review", "ifcScore", "85"),
  ]);
  const v = await file(id, folderId, "A.ifc", 2);
  const task: TimelineTask = { code: "T1", name: "Task", start: "2026-01-01", finish: "2026-01-02",
    progress: 0, actualStart: null, actualFinish: null, guids: [] };
  const plan = { asOf: task.start, revision: 1 };
  await db.insert(modelTimelines).values([
    { ...plan, versionId: v.first, tasks: [task] },
    { ...plan, versionId: v.versionId, tasks: [task, { ...task, code: "T2", guids: ["G"] }] },
  ]);
  const line = { id: randomUUID(), group: "A", code: "C1", name: "Line", unit: "m", quantity: 3, rate: 987654321 };
  const content = { adjustment: 0, note: "", party: "", date: task.start, scopes: [], lines: [line,
    { ...line, code: "C2", quantity: 0 }, { ...line, code: "C3", rate: 0 }] };
  await db.insert(costRecords).values({ projectId: id, number: 1, revision: 1, title: "5D", stage: "estimate",
    bookRevision: 1, total: 0, updatedBy: user.name, content });
  const result = await report();
  expect(result.rows).toMatchObject([
    { passed: 1, failed: 1, status: "fail", samples: ["A.ifc V2 · T1"] },
    { passed: 1, failed: 2, status: "fail", samples: ["#1 · C2", "#1 · C3"] },
    { status: "unknown", unknown: 1 },
  ]);
  expect(JSON.stringify(result)).not.toContain("987654321");
  await db.update(projects).set({ settings: { modules: { coordination: false } } }).where(eq(projects.id, id));
  const disabled = await loadBimCompliance(db, await projectAccess(db, id, user));
  for (const row of disabled.rows) expect(row).toMatchObject({ status: "unknown", passed: 0, failed: 0, unknown: 0, samples: [] });
});

it("reports distinct thresholds per approved clause and totals across a full page of visible records", async () => {
  const { id, folderId, report } = await fixture([rule("upload", "maxSizeMb", "1")]);
  await db.insert(bimDocuments).values({
    projectId: id, kind: "EIR", version: 4, status: "approved", title: "Requirements",
    sections: [{ id: "policy", title: "Files", body: "Up to 2 MiB" }],
    rules: [rule("upload", "maxSizeMb", "2")], authorId: author.id, authorName: author.name,
    submittedAt: new Date(), submittedBy: author.id, decidedAt: new Date(), decidedBy: user.id, decisionName: user.name,
  });
  const ids = await db.insert(files).values(Array.from({ length: 507 }, (_, i) => ({
    projectId: id, folderId, name: i + ".pdf",
  }))).returning({ id: files.id });
  await db.insert(fileVersions).values(ids.map(({ id }) => ({
    fileId: id, version: 1, storageKey: randomUUID(), size: 1048577, sha256: "a".repeat(64),
  })));
  const { rows } = await report();
  expect(rows).toMatchObject([
    { kind: "BEP", sectionNumber: 2, status: "fail", failed: 507, passed: 0 },
    { kind: "EIR", sectionNumber: 1, status: "pass", failed: 0, passed: 507 },
  ]);
  expect(rows[0]!.samples).toHaveLength(5);
});
