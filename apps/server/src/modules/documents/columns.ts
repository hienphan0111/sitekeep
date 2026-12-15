/**
 * Documents list columns (#357): which columns a member shows, in which order, per project (users.prefs),
 * the project default a project administrator sets (projects.settings.documents.columns), the sources of
 * the dynamic columns (naming standard fields, title-block fields), the optional title-block data of a
 * folder listing and the Excel export of the list as shown.
 */
import { eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { cleanDocColumns, DOC_COLUMNS_MAX, type DocumentsColumnsDto, type FileExtractionDto } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { projectAccess, requireProjectAdmin } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import { writeXlsx } from "../../core/formats/xlsx.js";
import type { Db } from "../../db/index.js";
import { projects, users } from "../../db/schema.js";
import { docExtractions } from "../../db/schema-docintel.js";
import { mergeNameFields, standardsInUse } from "./name-fields.js";

const columnsBody = z.object({ columns: z.array(z.string().max(200)).max(DOC_COLUMNS_MAX) });

/** Title-block keys are looked for in the project's most recent read PDFs only, so the query stays cheap. */
const ANTET_SAMPLE = 5000;
const CHUNK = 2000;

/** Title-block keys seen in the project's read PDFs, in first-seen order of the known keys. */
export async function projectAntetKeys(db: Db, projectId: string): Promise<string[]> {
  const rows = await db.execute<{ key: string }>(sql`select distinct f->>'key' as key
    from (select ${docExtractions.antet} as antet from ${docExtractions}
          where ${docExtractions.projectId} = ${projectId} and ${docExtractions.status} = 'done'
          order by ${docExtractions.updatedAt} desc limit ${ANTET_SAMPLE}) d,
         jsonb_array_elements(case when jsonb_typeof(d.antet->'fields') = 'array' then d.antet->'fields' else '[]'::jsonb end) f
    where f->>'key' is not null and f->>'value' <> ''`);
  const list = (Array.isArray(rows) ? rows : (rows as { rows: { key: string }[] }).rows) as { key: string }[];
  return list.map((r) => r.key).sort();
}

/**
 * Title-block data of the given versions (folder listing with include=antet): one query per 2,000
 * versions, only the fields array of the stored result (not its pairs, codes and boxes).
 */
export async function extractionsByVersion(db: Db, versionIds: string[]): Promise<Map<string, FileExtractionDto>> {
  const out = new Map<string, FileExtractionDto>();
  const ids = [...new Set(versionIds)];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await db
      .select({
        versionId: docExtractions.versionId,
        status: docExtractions.status,
        fields: sql<{ key: string; value: string }[] | null>`${docExtractions.antet}->'fields'`,
        effectiveRevision: docExtractions.effectiveRevision,
        warnings: docExtractions.warnings,
        pageCount: docExtractions.pageCount,
      })
      .from(docExtractions)
      .where(inArray(docExtractions.versionId, ids.slice(i, i + CHUNK)));
    for (const r of rows) {
      const fields: Record<string, string> = {};
      if (Array.isArray(r.fields)) for (const f of r.fields) if (f?.key && f.value) fields[f.key] = String(f.value);
      out.set(r.versionId, {
        status: r.status,
        fields,
        effectiveRevision: r.effectiveRevision ?? null,
        warnings: r.warnings ?? [],
        pageCount: r.pageCount ?? null,
      });
    }
  }
  return out;
}

async function ownColumns(db: Db, userId: string, projectId: string): Promise<string[] | null> {
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId));
  const saved = row?.prefs?.documentsColumns?.[projectId];
  return Array.isArray(saved) ? cleanDocColumns(saved) : null;
}

export async function documentsColumnsRoutes(api: FastifyInstance, { db }: AppDeps): Promise<void> {
  api.get<{ Params: { pid: string } }>("/projects/:pid/documents-columns", async (req): Promise<DocumentsColumnsDto> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const saved = a.project.settings?.documents?.columns;
    const [columns, standards, antetKeys] = await Promise.all([
      ownColumns(db, a.user.id, a.project.id),
      standardsInUse(db, a.project.id),
      projectAntetKeys(db, a.project.id),
    ]);
    return {
      columns,
      projectDefault: Array.isArray(saved) ? cleanDocColumns(saved) : null,
      canSetDefault: a.isProjectAdmin,
      nameFields: mergeNameFields(standards),
      antetKeys,
    };
  });

  /** The caller's own choice for this project (any member). */
  api.put<{ Params: { pid: string } }>("/projects/:pid/documents-columns", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const columns = cleanDocColumns(columnsBody.parse(req.body).columns);
    await db
      .update(users)
      .set({
        prefs: sql`jsonb_set(coalesce(${users.prefs}, '{}'::jsonb), '{documentsColumns}',
          coalesce(${users.prefs}->'documentsColumns', '{}'::jsonb) || jsonb_build_object(${a.project.id}::text, ${JSON.stringify(columns)}::jsonb))`,
      })
      .where(eq(users.id, a.user.id));
    return { columns };
  });

  /** Forget the caller's choice: the project default (or the built-in one) applies again. */
  api.delete<{ Params: { pid: string } }>("/projects/:pid/documents-columns", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    await db
      .update(users)
      .set({ prefs: sql`${users.prefs} #- array['documentsColumns', ${a.project.id}::text]` })
      .where(eq(users.id, a.user.id));
    return { columns: null };
  });

  /** Project default (project administrators): what members who chose nothing see. */
  api.put<{ Params: { pid: string } }>("/projects/:pid/documents-columns/default", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const columns = cleanDocColumns(columnsBody.parse(req.body).columns);
    await db
      .update(projects)
      .set({
        settings: sql`jsonb_set(coalesce(${projects.settings}, '{}'::jsonb), '{documents}',
          coalesce(${projects.settings}->'documents', '{}'::jsonb) || jsonb_build_object('columns', ${JSON.stringify(columns)}::jsonb))`,
      })
      .where(eq(projects.id, a.project.id));
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "project.documents_columns_default",
      targetType: "project",
      targetId: a.project.id,
      details: { columns },
    });
    return { projectDefault: columns };
  });

  api.delete<{ Params: { pid: string } }>("/projects/:pid/documents-columns/default", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    await db
      .update(projects)
      .set({ settings: sql`${projects.settings} #- '{documents,columns}'` })
      .where(eq(projects.id, a.project.id));
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "project.documents_columns_default",
      targetType: "project",
      targetId: a.project.id,
      details: { columns: null },
    });
    return { projectDefault: null };
  });

  /**
   * The list as the member sees it (shown columns in their order, filtered and sorted rows) → .xlsx.
   * The rows come from the page, which only has what the member may see; the server only writes the file.
   */
  const exportBody = z.object({
    name: z.string().trim().max(200).default(""),
    columns: z.array(z.object({ title: z.string().max(300), width: z.number().min(4).max(120).optional() })).min(1).max(DOC_COLUMNS_MAX + 2),
    rows: z.array(z.array(z.union([z.string().max(10000), z.number(), z.null()])).max(DOC_COLUMNS_MAX + 2)).max(50000),
  });
  api.post<{ Params: { pid: string } }>("/projects/:pid/documents/export", async (req, reply) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const body = exportBody.parse(req.body);
    const width = body.columns.length;
    const rows = body.rows.map((r) => (r.length > width ? r.slice(0, width) : r));
    const base = (body.name || a.project.code).replace(/[\\/:*?"<>|\[\]]/g, "_");
    const buf = await writeXlsx([{ name: base.slice(0, 31) || "Sheet1", columns: body.columns, rows }]);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "documents.exported",
      targetType: "project",
      targetId: a.project.id,
      details: { name: body.name, rows: rows.length, columns: body.columns.map((c) => c.title) },
    });
    const fileName = `${base}.xlsx`;
    reply.header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    reply.header(
      "Content-Disposition",
      `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    return reply.send(buf);
  });
}
