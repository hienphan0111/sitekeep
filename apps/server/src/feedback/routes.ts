/**
 * In-app feedback ("Geri bildirim", docs/features/FEEDBACK.md) and the self-hosted usage count (#207 §11).
 * Feedback is collected only: the sender gets a thank-you, no list and no replies.
 *
 * Any signed-in person:
 *   POST /feedback                                 a problem report or a suggestion, with images (data URLs)
 * System administrators (Yönetim → Geri Bildirimler):
 *   GET    /admin/feedback?kind&category&status&projectId&companyId&from&to&q
 *   GET    /admin/feedback/export?format=csv|xlsx&…the same filters
 *   GET    /admin/feedback/:id                     with images, context, internal note, GitHub link
 *   GET    /admin/feedback/:id/attachments/:aid    an image
 *   GET    /admin/feedback/:id/screenshot          the screenshot of an older record
 *   PATCH  /admin/feedback/:id                     { status?, category?, internalNote?, githubUrl? }
 *   DELETE /admin/feedback/:id
 * Usage count:
 *   GET  /usage/enabled, POST /usage, GET /admin/usage?days=30
 *
 * Nothing here leaves the server: no GitHub calls (the link is a URL field), no e-mail. New records
 * notify the system administrators in the app. Rate limit per person and hour.
 */
import { and, desc, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_KINDS,
  FEEDBACK_MAX_MESSAGE,
  FEEDBACK_MAX_NOTE,
  FEEDBACK_MAX_TITLE,
  FEEDBACK_MAX_TOTAL_BYTES,
  FEEDBACK_STATUSES,
  feedbackRef,
  type FeedbackDetailDto,
  type FeedbackListDto,
  type FeedbackStatus,
  type NewFeedbackResult,
  type UsageReportDto,
} from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import { sourceCommit, versionLabel } from "../app/about.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, forbidden, notFound, HttpError } from "../core/platform/http.js";
import { isUuid, projectAccess } from "../core/security/access.js";
import { writeXlsx } from "../core/formats/xlsx.js";
import { toCsv } from "../docintel/export.js";
import type { Db } from "../db/index.js";
import { companies, feedback, feedbackAttachments, projects, usageCounts, users } from "../db/schema.js";
import { msg, tReq } from "../i18n/index.js";
import { privacyState } from "../privacy/settings.js";
import { notify } from "../workflow/service.js";
import { decodeAttachments, deleteFeedback, listSelect, loadDetail, toListItem } from "./service.js";

/** "projects/:id/issues", "home", "administration": lowercase words (no digits, so no ids), ":id" and slashes. */
export const PAGE_PATTERN = /^[a-z-]+(\/(:id|[a-z-]+)){0,5}$/;
/** New items per person and hour. */
export const FEEDBACK_PER_HOUR = 10;
const LIST_LIMIT = 1000;
const GITHUB_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(issues|pull|discussions)\/\d+([#?].*)?$/;

const contextSchema = z
  .object({
    path: z.string().max(300).regex(/^\/[^?#\s]*$/).optional(),
    browser: z.string().trim().max(80).optional(),
    os: z.string().trim().max(60).optional(),
    language: z.string().trim().max(20).optional(),
    screen: z.string().trim().max(60).optional(),
    appVersion: z.string().trim().max(40).optional(),
  })
  .strip();

const newSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  category: z.enum(FEEDBACK_CATEGORIES),
  title: z.string().trim().max(FEEDBACK_MAX_TITLE).nullable().optional(),
  message: z.string().trim().min(1).max(FEEDBACK_MAX_MESSAGE),
  page: z.string().max(200).regex(PAGE_PATTERN),
  projectId: z.string().uuid().nullable().optional(),
  context: contextSchema.default({}),
  attachments: z
    .array(z.object({ name: z.string().max(200), dataUrl: z.string().max(Math.ceil(FEEDBACK_MAX_TOTAL_BYTES * 1.4)), screenshot: z.boolean().optional() }))
    .max(10)
    .optional(),
});

const filterSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS).optional(),
  category: z.enum(FEEDBACK_CATEGORIES).optional(),
  status: z.enum(FEEDBACK_STATUSES).optional(),
  projectId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  q: z.string().trim().max(200).optional(),
});
type Filters = z.infer<typeof filterSchema>;

function requireAdmin(req: FastifyRequest) {
  if (!req.user?.isAdmin) throw forbidden(msg("feedback:errors.adminOnly"));
}

function adminOnlyUsage(req: FastifyRequest) {
  if (!req.user?.isAdmin) throw forbidden(msg("privacy:feedback.adminOnly"));
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function cleanQuery(q: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== "" && v !== undefined && v !== null));
}

/** The WHERE of the administrators' list and export. */
function whereOf(f: Filters): SQL | undefined {
  const parts: (SQL | undefined)[] = [
    f.kind ? eq(feedback.kind, f.kind) : undefined,
    f.category ? eq(feedback.category, f.category) : undefined,
    f.status ? eq(feedback.status, f.status) : undefined,
    f.projectId ? eq(feedback.projectId, f.projectId) : undefined,
    f.companyId ? eq(users.companyId, f.companyId) : undefined,
    f.from ? gte(feedback.createdAt, new Date(`${f.from}T00:00:00Z`)) : undefined,
    f.to ? lte(feedback.createdAt, new Date(`${f.to}T23:59:59.999Z`)) : undefined,
  ];
  if (f.q) {
    const ref = /^(?:gb-?)?0*(\d{1,9})$/i.exec(f.q);
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push(
      or(
        ref ? eq(feedback.number, Number(ref[1])) : undefined,
        ilike(feedback.message, like),
        ilike(feedback.title, like),
        ilike(users.name, like),
        ilike(users.email, like),
        ilike(feedback.githubUrl, like),
      ),
    );
  }
  return and(...parts);
}

export async function recordUsage(db: Db, views: Record<string, number>, exits: Record<string, number>, day = today()): Promise<number> {
  const pages = new Set([...Object.keys(views), ...Object.keys(exits)].filter((p) => PAGE_PATTERN.test(p)));
  for (const page of pages) {
    const v = Math.max(0, Math.min(1000, Math.round(views[page] ?? 0)));
    const x = Math.max(0, Math.min(1000, Math.round(exits[page] ?? 0)));
    if (!v && !x) continue;
    await db
      .insert(usageCounts)
      .values({ day, page, views: v, exits: x })
      .onConflictDoUpdate({
        target: [usageCounts.day, usageCounts.page],
        set: { views: sql`${usageCounts.views} + ${v}`, exits: sql`${usageCounts.exits} + ${x}` },
      });
  }
  return pages.size;
}

/** 429 with Retry-After when `count` reached `limit` within the last hour. */
function rateLimited(count: number, limit: number, oldest: Date | null, message: ReturnType<typeof msg>): void {
  if (count < limit) return;
  const wait = oldest ? Math.max(60, Math.ceil((oldest.getTime() + 3600_000 - Date.now()) / 1000)) : 3600;
  const err = new HttpError(429, "feedback_rate", message);
  err.headers = { "retry-after": String(wait) };
  throw err;
}

export async function feedbackRoutes(api: FastifyInstance, { db, storage }: AppDeps) {
  async function admins(except: string): Promise<string[]> {
    const rows = await db.select({ id: users.id }).from(users).where(and(eq(users.isAdmin, true), eq(users.disabled, false)));
    return rows.map((a) => a.id).filter((id) => id !== except);
  }

  // ---- The sender --------------------------------------------------------------------------------

  api.post("/feedback", { bodyLimit: Math.ceil(FEEDBACK_MAX_TOTAL_BYTES * 1.45) + 64 * 1024 }, async (req): Promise<NewFeedbackResult> => {
    const body = newSchema.parse(req.body);
    const user = req.user!;
    const since = new Date(Date.now() - 3600_000);
    const [recent] = await db
      .select({ n: sql<number>`count(*)::int`, oldest: sql<string | null>`min(${feedback.createdAt})` })
      .from(feedback)
      .where(and(eq(feedback.userId, user.id), gte(feedback.createdAt, since)));
    rateLimited(Number(recent?.n ?? 0), FEEDBACK_PER_HOUR, recent?.oldest ? new Date(recent.oldest) : null, msg("feedback:errors.tooMany"));
    // The project is linked only when the person can open it.
    const project = body.projectId ? (await projectAccess(db, body.projectId, user)).project : null;
    const images = decodeAttachments(body.attachments);
    const [row] = await db
      .insert(feedback)
      .values({
        userId: user.id,
        kind: body.kind,
        category: body.category,
        title: body.title || null,
        message: body.message,
        page: body.page,
        projectId: project?.id ?? null,
        context: { ...body.context, serverVersion: versionLabel() ?? (sourceCommit() ? `dev-${sourceCommit()}` : null) },
      })
      .returning();
    const item = row!;
    const stored: string[] = [];
    try {
      for (const img of images) {
        const obj = await storage.putBytes(img.bytes, `feedback/${item.id}`);
        stored.push(obj.key);
        await db.insert(feedbackAttachments).values({ feedbackId: item.id, storageKey: obj.key, name: img.name, mime: img.mime, size: img.bytes.length, screenshot: img.screenshot });
      }
    } catch (err) {
      await db.delete(feedback).where(eq(feedback.id, item.id));
      for (const key of stored) await storage.remove(key).catch(() => undefined);
      throw err;
    }
    const ref = feedbackRef(item.number);
    await audit(db, {
      projectId: project?.id ?? null,
      userId: user.id,
      action: "feedback.created",
      targetType: "feedback",
      targetId: item.id,
      details: { ref, kind: item.kind, category: item.category, attachments: images.length },
    });
    await notify(db, await admins(user.id), {
      projectId: project?.id ?? null,
      kind: "feedback",
      title: msg(item.kind === "problem" ? "feedback:notify.problem" : "feedback:notify.idea", { ref, name: user.name || user.email }),
      body: (item.title || item.message).slice(0, 300),
      link: `/administration?tab=feedback&id=${item.id}`,
      actorId: user.id,
      mail: false,
    });
    return { id: item.id };
  });

  // ---- System administrators ---------------------------------------------------------------------

  async function listRows(f: Filters, limit: number) {
    return db
      .select(listSelect())
      .from(feedback)
      .leftJoin(users, eq(users.id, feedback.userId))
      .leftJoin(companies, eq(companies.id, users.companyId))
      .leftJoin(projects, eq(projects.id, feedback.projectId))
      .where(whereOf(f))
      .orderBy(desc(feedback.createdAt))
      .limit(limit);
  }

  api.get<{ Querystring: Record<string, string | undefined> }>("/admin/feedback", async (req): Promise<FeedbackListDto> => {
    requireAdmin(req);
    const f = filterSchema.parse(cleanQuery(req.query));
    const rows = await listRows(f, LIST_LIMIT + 1);
    const byStatus = await db.select({ status: feedback.status, n: sql<number>`count(*)::int` }).from(feedback).groupBy(feedback.status);
    const counts = Object.fromEntries(FEEDBACK_STATUSES.map((s) => [s, 0])) as Record<FeedbackStatus, number>;
    for (const r of byStatus) if (r.status in counts) counts[r.status] = Number(r.n) || 0;
    const projectRows = await db
      .selectDistinct({ id: projects.id, code: projects.code, name: projects.name })
      .from(feedback)
      .innerJoin(projects, eq(projects.id, feedback.projectId));
    const companyRows = await db
      .selectDistinct({ id: companies.id, name: companies.name })
      .from(feedback)
      .innerJoin(users, eq(users.id, feedback.userId))
      .innerJoin(companies, eq(companies.id, users.companyId));
    return {
      items: rows.slice(0, LIST_LIMIT).map(toListItem),
      projects: projectRows.sort((a, b) => a.code.localeCompare(b.code, "tr")),
      companies: companyRows.sort((a, b) => a.name.localeCompare(b.name, "tr")),
      counts,
      truncated: rows.length > LIST_LIMIT,
    };
  });

  api.get<{ Querystring: Record<string, string | undefined> }>("/admin/feedback/export", async (req, reply) => {
    requireAdmin(req);
    const { format = "xlsx", ...rest } = cleanQuery(req.query) as Record<string, string>;
    if (format !== "xlsx" && format !== "csv") throw badRequest(msg("feedback:errors.exportFormat"));
    const f = filterSchema.parse(rest);
    const rows = await listRows(f, 20_000);
    const t = tReq(req);
    const keys = ["ref", "date", "kind", "category", "status", "title", "message", "user", "email", "company", "project", "page", "browser", "version", "attachments", "note", "github", "updated"] as const;
    const columns = keys.map((k) => t(`feedback:export.columns.${k}`));
    const dmy = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");
    const data = rows.map((r) => {
      const ctx = r.f.context ?? {};
      return [
        feedbackRef(r.f.number),
        dmy(r.f.createdAt),
        t(`feedback:kind.${r.f.kind}`),
        t(`feedback:category.${r.f.category}`),
        t(`feedback:status.${r.f.status}`),
        r.f.title ?? "",
        r.f.message,
        r.userName ?? "",
        r.userEmail ?? "",
        r.companyName ?? "",
        r.projectCode ? `${r.projectCode} ${r.projectName ?? ""}`.trim() : "",
        ctx.path ?? r.f.page,
        [ctx.browser, ctx.os].filter(Boolean).join(" · ") || (r.f.client ?? ""),
        ctx.serverVersion ?? ctx.appVersion ?? "",
        Number(r.attachments) || 0,
        r.f.internalNote ?? "",
        r.f.githubUrl ?? "",
        dmy(r.f.updatedAt),
      ];
    });
    await audit(db, { userId: req.user!.id, action: "feedback.exported", targetType: "feedback", details: { count: rows.length, format, filters: f } });
    const name = `${t("feedback:export.fileName")}-${today()}`;
    const disposition = (file: string) => `attachment; filename="${file.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(file)}`;
    if (format === "csv") {
      reply.header("Content-Type", "text/csv; charset=utf-8").header("Content-Disposition", disposition(`${name}.csv`));
      return reply.send(toCsv(columns, data));
    }
    const widths = [9, 16, 18, 16, 16, 30, 60, 22, 26, 22, 24, 30, 22, 12, 8, 40, 30, 16];
    const buf = await writeXlsx([{ name: t("feedback:export.sheetName"), columns: columns.map((title, i) => ({ title, width: widths[i] })), rows: data }]);
    reply.header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").header("Content-Disposition", disposition(`${name}.xlsx`));
    return reply.send(buf);
  });

  async function adminItem(req: FastifyRequest<{ Params: { id: string } }>) {
    requireAdmin(req);
    if (!isUuid(req.params.id)) throw notFound(msg("feedback:entity"));
    const [row] = await db.select().from(feedback).where(eq(feedback.id, req.params.id));
    if (!row) throw notFound(msg("feedback:entity"));
    return row;
  }

  api.get<{ Params: { id: string } }>("/admin/feedback/:id", async (req): Promise<FeedbackDetailDto> => {
    const row = await adminItem(req);
    return (await loadDetail(db, row.id))!;
  });

  api.get<{ Params: { id: string; aid: string } }>("/admin/feedback/:id/attachments/:aid", async (req, reply) => {
    const row = await adminItem(req);
    if (!isUuid(req.params.aid)) throw notFound(msg("feedback:attachmentEntity"));
    const [a] = await db
      .select()
      .from(feedbackAttachments)
      .where(and(eq(feedbackAttachments.id, req.params.aid), eq(feedbackAttachments.feedbackId, row.id)));
    if (!a) throw notFound(msg("feedback:attachmentEntity"));
    return reply
      .header("content-type", a.mime)
      .header("cache-control", "private, max-age=3600")
      .header("x-content-type-options", "nosniff")
      .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(a.name)}`)
      .send(storage.get(a.storageKey));
  });

  api.get<{ Params: { id: string } }>("/admin/feedback/:id/screenshot", async (req, reply) => {
    const row = await adminItem(req);
    const [, type, data] = /^data:(image\/(?:jpeg|png|webp));base64,(.*)$/.exec(row.screenshot ?? "") ?? [];
    if (!type || !data) throw notFound(msg("feedback:attachmentEntity"));
    return reply.header("content-type", type).header("cache-control", "private, no-store").header("x-content-type-options", "nosniff").send(Buffer.from(data, "base64"));
  });

  api.patch<{ Params: { id: string } }>("/admin/feedback/:id", async (req): Promise<FeedbackDetailDto> => {
    const row = await adminItem(req);
    const body = z
      .object({
        status: z.enum(FEEDBACK_STATUSES).optional(),
        category: z.enum(FEEDBACK_CATEGORIES).optional(),
        internalNote: z.string().max(FEEDBACK_MAX_NOTE).nullable().optional(),
        githubUrl: z.string().trim().max(500).nullable().optional(),
      })
      .parse(req.body);
    const githubUrl = body.githubUrl === undefined ? undefined : body.githubUrl ? body.githubUrl : null;
    if (githubUrl && !GITHUB_URL.test(githubUrl)) throw badRequest(msg("feedback:errors.githubUrl"));
    const note = body.internalNote === undefined ? undefined : body.internalNote?.trim() ? body.internalNote.trim() : null;
    const changes: Record<string, { from: unknown; to: unknown } | true> = {};
    if (body.status && body.status !== row.status) changes.status = { from: row.status, to: body.status };
    if (body.category && body.category !== row.category) changes.category = { from: row.category, to: body.category };
    if (githubUrl !== undefined && githubUrl !== row.githubUrl) changes.githubUrl = { from: row.githubUrl, to: githubUrl };
    // The note's text stays out of the audit log: only that it changed.
    if (note !== undefined && note !== row.internalNote) changes.internalNote = true;
    if (Object.keys(changes).length) {
      await db
        .update(feedback)
        .set({
          ...(changes.status ? { status: body.status } : {}),
          ...(changes.category ? { category: body.category } : {}),
          ...(changes.githubUrl ? { githubUrl } : {}),
          ...(changes.internalNote ? { internalNote: note } : {}),
          updatedAt: new Date(),
        })
        .where(eq(feedback.id, row.id));
      await audit(db, { projectId: row.projectId, userId: req.user!.id, action: "feedback.updated", targetType: "feedback", targetId: row.id, details: { ref: feedbackRef(row.number), changes } });
    }
    return (await loadDetail(db, row.id))!;
  });

  api.delete<{ Params: { id: string } }>("/admin/feedback/:id", async (req) => {
    const row = await adminItem(req);
    await deleteFeedback(db, storage, [row.id]);
    await audit(db, { projectId: row.projectId, userId: req.user!.id, action: "feedback.deleted", targetType: "feedback", targetId: row.id, details: { ref: feedbackRef(row.number) } });
    return { ok: true };
  });

  // ---- Usage count -------------------------------------------------------------------------------

  api.get("/usage/enabled", async () => ({ on: privacyState().settings.usageMetrics }));

  api.post("/usage", async (req, reply) => {
    const body = z
      .object({
        views: z.record(z.string().max(120), z.number().int().min(0).max(1000)).default({}),
        exits: z.record(z.string().max(120), z.number().int().min(0).max(1000)).default({}),
      })
      .parse(req.body);
    if (Object.keys(body.views).length + Object.keys(body.exits).length > 100) throw badRequest(msg("privacy:feedback.tooManyPages"));
    if (privacyState().settings.usageMetrics) await recordUsage(db, body.views, body.exits);
    return reply.code(204).send();
  });

  api.get<{ Querystring: { days?: string } }>("/admin/usage", async (req): Promise<UsageReportDto> => {
    adminOnlyUsage(req);
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
    const from = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const pages = await db
      .select({ page: usageCounts.page, views: sql<number>`sum(${usageCounts.views})::int`, exits: sql<number>`sum(${usageCounts.exits})::int` })
      .from(usageCounts)
      .where(gte(usageCounts.day, from))
      .groupBy(usageCounts.page)
      .orderBy(desc(sql`sum(${usageCounts.views})`));
    const daily = await db
      .select({ day: usageCounts.day, views: sql<number>`sum(${usageCounts.views})::int` })
      .from(usageCounts)
      .where(gte(usageCounts.day, from))
      .groupBy(usageCounts.day)
      .orderBy(usageCounts.day);
    return { days, on: privacyState().settings.usageMetrics, pages, daily: daily.map((d) => ({ day: String(d.day), views: d.views })) };
  });
}
