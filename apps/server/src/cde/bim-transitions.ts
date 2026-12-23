import { and, eq, inArray, isNull } from "drizzle-orm";
import type { CdeState } from "@sitekeep/shared";
import { FolderTree } from "../core/security/access.js";
import { notFound } from "../core/platform/http.js";
import type { Db } from "../db/index.js";
import { auditLog, fileVersions, files } from "../db/schema.js";
import { msg } from "../i18n/index.js";
import { assertBimFile, loadBimPolicy } from "./bim-policy.js";
import { cdeStateOf } from "./state.js";

const versionData = {
  size: fileVersions.size, suitabilityCode: fileVersions.suitabilityCode, revisionCode: fileVersions.revisionCode,
};
const current = and(eq(fileVersions.fileId, files.id), eq(fileVersions.version, files.currentVersion));

/** Renames, moves and the administrator override must meet the approved project rules. */
export async function assertBimMove(
  tx: Db, tree: FolderTree, file: typeof files.$inferSelect, target: string, name: string, documentCode: string | null,
) {
  const stage = cdeStateOf(tree, target);
  const sameState = stage === cdeStateOf(tree, file.folderId);
  const renamed = name !== file.name;
  if (!renamed && (!stage || stage === "wip" || sameState)) return;
  const policy = await loadBimPolicy(tx, file.projectId);
  if (!policy.some(doc => doc.rules.some(rule => (renamed && rule.stage === "upload") || rule.stage === stage))) return;
  const [version] = await tx.select(versionData).from(files).innerJoin(fileVersions, current)
    .where(and(eq(files.id, file.id), eq(files.projectId, file.projectId), isNull(files.deletedAt))).for("update");
  if (!version) throw notFound(msg("documents:entities.fileVersion"));
  const input = { name, documentCode, ...version };
  if (renamed) assertBimFile(policy, "upload", input);
  // reviewOnly governs admission to the state, not a new name within the same state.
  if (stage && stage !== "wip") assertBimFile(policy, stage, { ...input, viaReview: sameState });
}

/** A move or explicit state change also changes the descendants that inherit that state. */
export async function assertBimFolderTransition(
  db: Db, tree: FolderTree, folderId: string, change: { state?: CdeState | null; parentId?: string },
) {
  const root = tree.get(folderId);
  const parent = change.parentId ?? root.parentId;
  const own = change.state === undefined ? root.state : change.state;
  const stage = own ?? (parent && cdeStateOf(tree, parent));
  if (!stage || stage === "wip" || stage === cdeStateOf(tree, folderId)) return;
  const policy = await loadBimPolicy(db, root.projectId);
  if (!policy.some(doc => doc.rules.some(rule => rule.stage === stage))) return;
  const affected = [folderId];
  for (const id of affected) {
    for (const child of tree.children.get(id) ?? []) if (!child.state) affected.push(child.id);
  }
  const query = db.select({ name: files.name, documentCode: files.documentCode, ...versionData })
    .from(files).innerJoin(fileVersions, current)
    .where(and(eq(files.projectId, root.projectId), inArray(files.folderId, affected), isNull(files.deletedAt)));
  // A single live document suffices to refuse a review-only transition of an entire subtree.
  const gated = policy.some(doc => doc.rules.some(rule => rule.stage === stage && rule.key === "reviewOnly"));
  const rows = gated ? await query.limit(1) : await query;
  for (const row of rows) assertBimFile(policy, stage, row);
}

/** Called inside the restore transaction, after the affected folders are visible again. */
export async function assertBimRestore(tx: Db, projectId: string, ids: string[], renamed = false) {
  if (!ids.length) return;
  const policy = await loadBimPolicy(tx, projectId);
  if (!policy.length) return;
  const tree = await FolderTree.load(tx, projectId);
  const rows = await tx.select({
    name: files.name, documentCode: files.documentCode, folderId: files.folderId, versionId: fileVersions.id, ...versionData,
  }).from(files).innerJoin(fileVersions, current).where(and(eq(files.projectId, projectId), inArray(files.id, ids)));
  // A parent can have moved while its subtree was in the bin. Only a previously
  // approved transition of this exact version to this state satisfies reviewOnly.
  const admitted = new Set<string>();
  if (policy.some(doc => doc.rules.some(rule => rule.key === "reviewOnly"))) {
    const events = await tx.select({ details: auditLog.details }).from(auditLog).where(and(
      eq(auditLog.projectId, projectId), eq(auditLog.action, "cde.transition"), inArray(auditLog.targetId, ids),
    ));
    for (const { details } of events) if (details?.reviewId && (details.mode === "review" || details.mode === "auto")) {
      admitted.add(String(details.versionId) + "/" + details.toState);
    }
  }
  for (const row of rows) {
    if (renamed) assertBimFile(policy, "upload", row);
    const stage = cdeStateOf(tree, row.folderId);
    if (stage && stage !== "wip") assertBimFile(policy, stage, {
      ...row, viaReview: admitted.has(row.versionId + "/" + stage),
    });
  }
}
