/**
 * Markup and issue counts per file (#355): the Documents list's "Markups" / "Issues" columns and the
 * report datasets (`files`, `markups`, `issues`).
 *
 * Visibility is the PDF viewer's (routes/markups.ts): a draft counts only for its author, a markup
 * made inside a review only once released to the file, and the caller sees only files they may see
 * (callers filter the rows with the folder permission / `fileVisibility`). Counts are computed in
 * one statement per folder or project (no query per file); they use files_folder_idx,
 * file_markups_version_idx and issue_links_target_idx.
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db/index.js";

export interface MarkupIssueCounts {
  fileId: string;
  versionId: string;
  folderId: string;
  createdBy: string | null;
  securityClass: string | null;
  markupCount: number;
  /** Of those, the user's own drafts. */
  draftMarkupCount: number;
  issueCount: number;
  openIssueCount: number;
}

/** Markups the user sees among a file's markups (routes/markups.ts), for the alias `m`. */
const visibleSql = (userId: string) =>
  sql`(m.published OR m.author_id = ${userId}) AND (m.review_id IS NULL OR m.released_at IS NOT NULL)`;

function rowsOf<T>(res: unknown): T[] {
  const r = res as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

/**
 * Counts on the current version of the files of one folder (`folderId`) or of the whole project.
 * Only files with at least one markup or issue are returned; the caller still filters them by
 * permission (the row carries folder, creator and security class for that).
 */
export async function fileMarkupIssueCounts(
  db: Db,
  o: { projectId: string; userId: string; folderId?: string },
): Promise<MarkupIssueCounts[]> {
  const scope = o.folderId ? sql`f.folder_id = ${o.folderId}` : sql`f.project_id = ${o.projectId}`;
  const res = await db.execute(sql`
    WITH v AS (
      SELECT f.id AS file_id, fv.id AS version_id, f.folder_id, f.created_by, f.security_class
      FROM files f JOIN file_versions fv ON fv.file_id = f.id AND fv.version = f.current_version
      WHERE ${scope} AND f.project_id = ${o.projectId} AND f.deleted_at IS NULL
    ),
    m AS (
      SELECT m.id, m.version_id, m.published FROM v JOIN file_markups m ON m.version_id = v.version_id
      WHERE ${visibleSql(o.userId)}
    ),
    l AS (
      SELECT v.version_id, il.issue_id FROM v JOIN issue_links il ON il.kind = 'version' AND il.target_id = v.version_id
      UNION
      SELECT m.version_id, il.issue_id FROM m JOIN issue_links il ON il.kind = 'markup' AND il.target_id = m.id
    ),
    mc AS (SELECT version_id, count(*)::int AS n, (count(*) FILTER (WHERE NOT published))::int AS drafts FROM m GROUP BY version_id),
    ic AS (
      SELECT l.version_id, count(*)::int AS total, (count(*) FILTER (WHERE i.status <> 'closed'))::int AS open
      FROM l JOIN issues i ON i.id = l.issue_id AND i.project_id = ${o.projectId}
      GROUP BY l.version_id
    )
    SELECT v.file_id, v.version_id, v.folder_id, v.created_by, v.security_class,
      coalesce(mc.n, 0) AS markups, coalesce(mc.drafts, 0) AS drafts, coalesce(ic.total, 0) AS issues, coalesce(ic.open, 0) AS open_issues
    FROM v
    LEFT JOIN mc ON mc.version_id = v.version_id
    LEFT JOIN ic ON ic.version_id = v.version_id
    WHERE mc.n IS NOT NULL OR ic.total IS NOT NULL`);
  return rowsOf<{
    file_id: string;
    version_id: string;
    folder_id: string;
    created_by: string | null;
    security_class: string | null;
    markups: number;
    drafts: number;
    issues: number;
    open_issues: number;
  }>(res).map((r) => ({
    fileId: r.file_id,
    versionId: r.version_id,
    folderId: r.folder_id,
    createdBy: r.created_by,
    securityClass: r.security_class,
    markupCount: Number(r.markups),
    draftMarkupCount: Number(r.drafts),
    issueCount: Number(r.issues),
    openIssueCount: Number(r.open_issues),
  }));
}

export interface MarkupReportRow {
  id: string;
  versionId: string;
  version: number;
  page: number;
  shapeCount: number;
  authorId: string;
  published: boolean;
  fromReview: boolean;
  createdAt: Date;
  updatedAt: Date;
  fileId: string;
  fileName: string;
  currentVersion: number;
  folderId: string;
  createdBy: string | null;
  securityClass: string | null;
  issueCount: number;
  openIssueCount: number;
}

/** Every markup of the project the user sees (all versions), with its linked-issue counts. */
export async function projectMarkups(db: Db, projectId: string, userId: string): Promise<MarkupReportRow[]> {
  const res = await db.execute(sql`
    SELECT m.id, m.version_id, fv.version, m.page, jsonb_array_length(m.shapes) AS shape_count, m.author_id, m.published, m.review_id IS NOT NULL AS from_review,
      m.created_at, m.updated_at, f.id AS file_id, f.name AS file_name, f.current_version, f.folder_id, f.created_by, f.security_class,
      (SELECT count(*) FROM issue_links il JOIN issues i ON i.id = il.issue_id AND i.project_id = ${projectId}
        WHERE il.kind = 'markup' AND il.target_id = m.id)::int AS issues,
      (SELECT count(*) FROM issue_links il JOIN issues i ON i.id = il.issue_id AND i.project_id = ${projectId}
        WHERE il.kind = 'markup' AND il.target_id = m.id AND i.status <> 'closed')::int AS open_issues
    FROM files f
    JOIN file_versions fv ON fv.file_id = f.id
    JOIN file_markups m ON m.version_id = fv.id
    WHERE f.project_id = ${projectId} AND f.deleted_at IS NULL AND ${visibleSql(userId)}`);
  return rowsOf<Record<string, unknown>>(res).map((r) => ({
    id: r.id as string,
    versionId: r.version_id as string,
    version: Number(r.version),
    page: Number(r.page),
    shapeCount: Number(r.shape_count),
    authorId: r.author_id as string,
    published: !!r.published,
    fromReview: !!r.from_review,
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date(r.updated_at as string),
    fileId: r.file_id as string,
    fileName: r.file_name as string,
    currentVersion: Number(r.current_version),
    folderId: r.folder_id as string,
    createdBy: (r.created_by as string | null) ?? null,
    securityClass: (r.security_class as string | null) ?? null,
    issueCount: Number(r.issues),
    openIssueCount: Number(r.open_issues),
  }));
}

export interface IssueFileRow {
  issueId: string;
  fileId: string;
  fileName: string;
  folderId: string;
  createdBy: string | null;
  securityClass: string | null;
}

/** Files each issue of the project is linked to (directly or through a markup the user sees). */
export async function issueFiles(db: Db, projectId: string, userId: string): Promise<IssueFileRow[]> {
  const res = await db.execute(sql`
    SELECT DISTINCT il.issue_id, f.id AS file_id, f.name AS file_name, f.folder_id, f.created_by, f.security_class
    FROM issue_links il
    JOIN issues i ON i.id = il.issue_id AND i.project_id = ${projectId}
    LEFT JOIN file_markups m ON il.kind = 'markup' AND m.id = il.target_id
    JOIN file_versions fv ON fv.id = CASE WHEN il.kind = 'version' THEN il.target_id ELSE m.version_id END
    JOIN files f ON f.id = fv.file_id AND f.project_id = ${projectId} AND f.deleted_at IS NULL
    WHERE il.kind = 'version' OR (il.kind = 'markup' AND ${visibleSql(userId)})`);
  return rowsOf<Record<string, unknown>>(res).map((r) => ({
    issueId: r.issue_id as string,
    fileId: r.file_id as string,
    fileName: r.file_name as string,
    folderId: r.folder_id as string,
    createdBy: (r.created_by as string | null) ?? null,
    securityClass: (r.security_class as string | null) ?? null,
  }));
}
