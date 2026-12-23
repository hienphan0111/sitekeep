import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { cdeStateOf } from "../../cde/state.js";
import { bimMinimum, bimFileProblems, loadBimPolicy } from "../../cde/bim-policy.js";
import { documentCodeOf } from "../../cde/document-code.js";
import { qualityPolicy } from "../../coordination/quality.js";
import { loadCodeSettings, codeErrorMsg } from "../../cde/codes.js";
import { assertDirectWriteAllowed } from "../../workflow/service.js";
import { codeProfile, validateCodes, NAMING_CHARSETS, checkStandard, validateName, type NamingStandard } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { FolderTree, projectAccess, requireAction, requireProjectAdmin } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import type { Db } from "../../db/index.js";
import { namingStandards } from "../../db/schema.js";
import { badRequest, notFound } from "../../core/platform/http.js";
import { msg, render, requestLanguage } from "../../i18n/index.js";
import { invalidateNameFields } from "./name-fields.js";

const valueSchema = z.object({
  code: z.string().trim().min(1),
  description: z.string().optional(),
  /** Parent codes (`dependsOn` of the field) after which the value is allowed. */
  parents: z.array(z.string().trim().min(1)).min(1).optional(),
});
/** false = metadata field (attribute only, not part of the name). */
const inName = z.boolean().optional();
/** false = in the name but not in the document code (e.g. a revision number). */
const inCode = z.boolean().optional();
const fieldSchema = z.discriminatedUnion("type", [
  z.object({
    name: z.string().trim().min(1),
    type: z.literal("list"),
    values: z.array(valueSchema).min(1),
    dependsOn: z.string().trim().min(1).optional(),
    inName,
    inCode,
  }),
  z.object({
    name: z.string().trim().min(1),
    type: z.literal("text"),
    minLength: z.number().int().min(0).optional(),
    maxLength: z.number().int().min(1).optional(),
    charset: z.enum(NAMING_CHARSETS).optional(),
    suggestions: z.array(valueSchema.omit({ parents: true })).max(5000).optional(),
    inName,
    inCode,
  }),
  z.object({
    name: z.string().trim().min(1),
    type: z.literal("number"),
    digits: z.number().int().min(1).max(12),
    minDigits: z.number().int().min(1).max(12).optional(),
    maxDigits: z.number().int().min(1).max(12).optional(),
    inName,
    inCode,
  }),
]);
export const standardSchema = z.object({
  name: z.string().trim().min(1),
  delimiter: z.string().length(1),
  fields: z.array(fieldSchema).min(1).max(30),
  allowSuffix: z.boolean().optional(),
  allowDelimiterInCodes: z.boolean().optional(),
  /** Longest name without the extension (ÇŞB 2026 EK-2: 35). */
  maxLength: z.number().int().min(1).max(1000).optional(),
});

export async function namingRoutes(api: FastifyInstance, { db }: AppDeps) {
  api.get<{ Params: { pid: string } }>("/projects/:pid/naming-standards", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const rows = await db
      .select()
      .from(namingStandards)
      .where(eq(namingStandards.projectId, a.project.id))
      .orderBy(asc(namingStandards.createdAt));
    return rows.map(toDto);
  });

  api.post<{ Params: { pid: string } }>("/projects/:pid/naming-standards", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const definition = parseStandard(req.body, requestLanguage(req));
    const [row] = await db.insert(namingStandards).values({ projectId: a.project.id, definition }).returning();
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "naming.created",
      targetType: "naming_standard",
      targetId: row!.id,
      details: { name: definition.name },
    });
    return toDto(row!);
  });

  api.put<{ Params: { pid: string; sid: string } }>("/projects/:pid/naming-standards/:sid", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const definition = parseStandard(req.body, requestLanguage(req));
    const [row] = await db
      .update(namingStandards)
      .set({ definition })
      .where(and(eq(namingStandards.id, req.params.sid), eq(namingStandards.projectId, a.project.id)))
      .returning();
    if (!row) throw notFound(msg("documents:entities.namingStandard"));
    // The fields read from the names follow the standard (#191 B7).
    await invalidateNameFields(db, a.project.id);
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "naming.updated",
      targetType: "naming_standard",
      targetId: row.id,
    });
    return toDto(row);
  });

  /**
   * Checks names against the standard that applies to a folder, without uploading.
   * Used by the web uploader, the MCP server and AECPilot deliveries.
   */
  api.post<{ Params: { pid: string } }>("/projects/:pid/naming/validate", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const body = z
      .object({
        folderId: z.string().uuid(),
        names: z.array(z.string().min(1)).min(1).max(1000),
        codes: z.object({
          suitabilityCode: z.string().trim().min(1).max(20),
          revisionCode: z.string().trim().min(1).max(20),
        }).optional(),
      })
      .parse(req.body);
    const tree = await FolderTree.load(db, a.project.id);
    requireAction(tree, a, body.folderId, "upload");
    const standard = await standardForFolder(db, tree, body.folderId);
    const bim = await loadBimPolicy(db,a.project.id);
    const state = cdeStateOf(tree, body.folderId);
    const lang = requestLanguage(req);
    let preflight;
    if (body.codes) {
      await assertDirectWriteAllowed(db, tree, body.folderId);
      const profile = codeProfile(await loadCodeSettings(db, a.project.id));
      const checked = validateCodes(profile, state, body.codes);
      const policy = body.names.some(name=>/\.(?:ifc|rvt)$/i.test(name))
        ? await qualityPolicy(db,a.project.id) : null;
      const minimum = bimMinimum(bim, policy?.rules.minimum ?? 0);
      preflight = {
        ...(policy && (policy.revision || minimum) ? { quality:{...policy.rules,minimum} } : {}),
        state, ...checked.codes,
        errors: checked.errors.map(error => render(requestLanguage(req), codeErrorMsg(profile, state, error))),
      };
    }
    return {
      ...(preflight ? { preflight } : {}),
      standard: standard?.name ?? null,
      results: body.names.map((name) => {
        const validation = standard ? validateName(standard, name, lang) : { ok: true, errors: [], fields: [] };
        // The ordinary web name checker has no codes yet. Revit sends both and gets a full preflight.
        if (!body.codes || !bim.length) return { name, ...validation };
        const file = { name, documentCode: documentCodeOf(standard,name), ...body.codes };
        const errors = [...validation.errors, ...bimFileProblems(bim,"upload",file,lang)];
        if (state && state !== "wip") errors.push(...bimFileProblems(bim,state,file,lang));
        return { name, ...validation, errors, ok: !errors.length };
      }),
    };
  });
}

export async function standardForFolder(db: Db, tree: FolderTree, folderId: string): Promise<NamingStandard | null> {
  const sid = tree.namingStandardId(folderId);
  if (!sid) return null;
  const [row] = await db.select().from(namingStandards).where(eq(namingStandards.id, sid));
  return row?.definition ?? null;
}

function parseStandard(body: unknown, lang: string): NamingStandard {
  const definition = standardSchema.parse(body) as NamingStandard;
  const problems = checkStandard(definition, lang);
  if (problems.length) throw badRequest(problems.join(" "), problems);
  return definition;
}

function toDto(r: typeof namingStandards.$inferSelect) {
  return { id: r.id, projectId: r.projectId, definition: r.definition };
}
