/**
 * Project letterhead of official letters (docs/features/CORRESPONDENCE.md "Letterhead"):
 *   GET  /projects/:pid/letterhead              every member (the letter PDF uses it)
 *   PUT  /projects/:pid/letterhead              project administrators
 *   GET  /projects/:pid/letterhead/preview.pdf  project administrators: a sample letter on it
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  LETTERHEAD_FOOTER_LINE_MAX,
  LETTERHEAD_FOOTER_MAX_LINES,
  LETTERHEAD_LOGO_MAX_BYTES,
  LETTERHEAD_TITLE_MAX,
  emptyLetter,
  letterLanguageFor,
  letterheadLogoBytes,
  normalizeLetterhead,
  type ProjectLetterhead,
} from "@sitekeep/shared";
import { audit } from "../../core/platform/audit.js";
import { badRequest } from "../../core/platform/http.js";
import { projectAccess, requireProjectAdmin } from "../../core/security/access.js";
import { projects } from "../../db/schema.js";
import { msg, render, requestLanguage } from "../../i18n/index.js";
import { letterPdf } from "../letter-pdf.js";
import { projectLetterhead } from "../pdf-attachments.js";
import type { WorksRouteContext } from "./route-helpers.js";

/** PNG or JPEG data URL within the size limit, checked by its first bytes too. */
function checkLogo(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = letterheadLogoBytes(value);
  if (!d) throw badRequest(msg("works:errors.letterheadLogo"));
  const bytes = Buffer.from(d.base64, "base64");
  const png = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((d.type === "png" && !png) || (d.type === "jpeg" && !jpeg)) throw badRequest(msg("works:errors.letterheadLogo"));
  if (bytes.length > LETTERHEAD_LOGO_MAX_BYTES) throw badRequest(msg("works:errors.letterheadLogoSize", { kb: Math.round(LETTERHEAD_LOGO_MAX_BYTES / 1024) }));
  return value;
}

const body = z
  .object({
    enabled: z.boolean(),
    logoLeft: z.string().max(1_000_000).nullable(),
    logoRight: z.string().max(1_000_000).nullable(),
    title: z.string().max(LETTERHEAD_TITLE_MAX),
    footerLines: z.array(z.string().max(LETTERHEAD_FOOTER_LINE_MAX)).max(LETTERHEAD_FOOTER_MAX_LINES),
  })
  .partial()
  .strict();

export function registerLetterheadRoutes(r: WorksRouteContext) {
  const { api, db } = r;

  api.get<{ Params: { pid: string } }>("/projects/:pid/letterhead", async (req): Promise<ProjectLetterhead> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    return normalizeLetterhead(a.project.settings?.letterhead);
  });

  api.put<{ Params: { pid: string } }>("/projects/:pid/letterhead", async (req): Promise<ProjectLetterhead> => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const input = body.parse(req.body);
    const before = normalizeLetterhead(a.project.settings?.letterhead);
    const next: ProjectLetterhead = normalizeLetterhead({
      ...before,
      ...input,
      ...(input.logoLeft !== undefined && { logoLeft: checkLogo(input.logoLeft) }),
      ...(input.logoRight !== undefined && { logoRight: checkLogo(input.logoRight) }),
    });
    await db.update(projects).set({ settings: { ...(a.project.settings ?? {}), letterhead: next } }).where(eq(projects.id, a.project.id));
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "project.letterhead_updated",
      targetType: "project",
      targetId: a.project.id,
      // The logos are not written to the log, only whether there is one and whether it changed.
      details: {
        enabled: next.enabled,
        title: next.title,
        footerLines: next.footerLines,
        logoLeft: !!next.logoLeft,
        logoRight: !!next.logoRight,
        ...(before.logoLeft !== next.logoLeft && { logoLeftChanged: true }),
        ...(before.logoRight !== next.logoRight && { logoRightChanged: true }),
      },
    });
    return next;
  });

  /** A sample letter on the letterhead as it is stored (also when it is switched off). */
  api.get<{ Params: { pid: string } }>("/projects/:pid/letterhead/preview.pdf", async (req, reply) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    requireProjectAdmin(a);
    const settings = a.project.settings ?? {};
    const letterhead = projectLetterhead({ ...settings, letterhead: { ...normalizeLetterhead(settings.letterhead), enabled: true } });
    const lang = requestLanguage(req);
    const text = (key: "sampleRecipient" | "sampleBody" | "sampleSubject" | "sampleNumber") => render(lang, msg(`works:letterhead.${key}`));
    const letter = emptyLetter(letterLanguageFor(lang));
    letter.recipient = { name: text("sampleRecipient"), address: "", email: "" };
    letter.body = text("sampleBody");
    letter.signer = { name: a.user.name, title: "" };
    const pdf = await letterPdf({
      company: letterhead?.title || a.project.name,
      projectCode: a.project.code,
      projectName: a.project.name,
      number: `${a.project.code}-${text("sampleNumber")}`,
      date: new Date(),
      title: text("sampleSubject"),
      letter,
      projectRef: null,
      docNo: null,
      references: [],
      letterhead,
    });
    reply.header("Content-Type", "application/pdf");
    reply.header("Content-Disposition", 'inline; filename="antet-ornek.pdf"');
    return reply.send(Buffer.from(pdf));
  });
}
