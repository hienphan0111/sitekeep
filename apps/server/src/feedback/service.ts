/**
 * In-app feedback (docs/features/FEEDBACK.md): attachment checks, the detail and list queries, and what
 * happens to a person's feedback in a personal data export and on anonymisation.
 */
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import {
  FEEDBACK_ATTACHMENT_TYPES,
  FEEDBACK_MAX_ATTACHMENTS,
  FEEDBACK_MAX_ATTACHMENT_BYTES,
  FEEDBACK_MAX_TOTAL_BYTES,
  feedbackRef,
  type FeedbackAttachmentDto,
  type FeedbackDetailDto,
  type FeedbackListItemDto,
  type NewFeedbackAttachment,
} from "@sitekeep/shared";
import type { Storage } from "../core/platform/storage.js";
import { badRequest } from "../core/platform/http.js";
import type { Db } from "../db/index.js";
import { companies, feedback, feedbackAttachments, projects, users } from "../db/schema.js";
import { msg } from "../i18n/index.js";

export type FeedbackRow = typeof feedback.$inferSelect;

export interface DecodedAttachment {
  name: string;
  mime: (typeof FEEDBACK_ATTACHMENT_TYPES)[number];
  bytes: Buffer;
  screenshot: boolean;
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;

/** The image type the bytes really are (magic numbers), whatever the data URL says. */
export function sniffImage(bytes: Uint8Array): DecodedAttachment["mime"] | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** A file name safe to show and to put in a ZIP: no folders, no control characters. */
export function safeAttachmentName(name: string, mime: string): string {
  const base = name.replace(/^.*[\\/]/, "").replace(/[\x00-\x1f"<>|:*?]/g, "_").trim().slice(0, 120);
  return base || `image.${mime === "image/jpeg" ? "jpg" : mime.slice(6)}`;
}

/** Decodes and checks the attachments of a new message: images only, count and size limits, real types. */
export function decodeAttachments(list: NewFeedbackAttachment[] | undefined): DecodedAttachment[] {
  const items = list ?? [];
  if (items.length > FEEDBACK_MAX_ATTACHMENTS) throw badRequest(msg("feedback:errors.attachmentCount", { max: FEEDBACK_MAX_ATTACHMENTS }));
  let total = 0;
  return items.map((a) => {
    const m = DATA_URL.exec(a.dataUrl);
    if (!m) throw badRequest(msg("feedback:errors.attachmentType"));
    const bytes = Buffer.from(m[2]!, "base64");
    if (!bytes.length || bytes.length > FEEDBACK_MAX_ATTACHMENT_BYTES)
      throw badRequest(msg("feedback:errors.attachmentSize", { mb: FEEDBACK_MAX_ATTACHMENT_BYTES / 1024 / 1024 }));
    total += bytes.length;
    if (total > FEEDBACK_MAX_TOTAL_BYTES) throw badRequest(msg("feedback:errors.attachmentTotal", { mb: FEEDBACK_MAX_TOTAL_BYTES / 1024 / 1024 }));
    const real = sniffImage(bytes);
    // The declared type must be what the bytes are: a renamed file or anything else is refused.
    if (!real || real !== m[1]) throw badRequest(msg("feedback:errors.attachmentType"));
    return { name: safeAttachmentName(a.name, real), mime: real, bytes, screenshot: !!a.screenshot };
  });
}

/** Images in lists (with an older record's screenshot). */
export const listColumns = {
  attachments: sql<number>`((select count(*) from ${feedbackAttachments} where ${feedbackAttachments.feedbackId} = ${feedback.id}) + (case when ${feedback.screenshot} is null then 0 else 1 end))::int`,
};

export function listSelect() {
  return {
    f: feedback,
    userName: users.name,
    userEmail: users.email,
    companyName: companies.name,
    projectCode: projects.code,
    projectName: projects.name,
    ...listColumns,
  };
}

type ListRow = {
  f: FeedbackRow;
  userName: string | null;
  userEmail: string | null;
  companyName: string | null;
  projectCode: string | null;
  projectName: string | null;
  attachments: number;
};

export function toListItem(r: ListRow): FeedbackListItemDto {
  const f = r.f;
  return {
    id: f.id,
    ref: feedbackRef(f.number),
    kind: f.kind,
    category: f.category,
    title: f.title,
    message: f.message,
    status: f.status,
    userId: f.userId,
    userName: r.userName,
    userEmail: r.userEmail,
    companyName: r.companyName,
    projectId: f.projectId,
    projectCode: r.projectCode,
    projectName: r.projectName,
    attachments: Number(r.attachments) || 0,
    hasNote: !!f.internalNote?.trim(),
    githubUrl: f.githubUrl,
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  };
}

/** One record with its images and context (system administrators). */
export async function loadDetail(db: Db, id: string): Promise<FeedbackDetailDto | null> {
  const [row] = await db
    .select(listSelect())
    .from(feedback)
    .leftJoin(users, eq(users.id, feedback.userId))
    .leftJoin(companies, eq(companies.id, users.companyId))
    .leftJoin(projects, eq(projects.id, feedback.projectId))
    .where(eq(feedback.id, id));
  if (!row) return null;
  const files = await db.select().from(feedbackAttachments).where(eq(feedbackAttachments.feedbackId, id)).orderBy(asc(feedbackAttachments.createdAt));
  const attachmentList: FeedbackAttachmentDto[] = files.map((a) => ({
    id: a.id,
    name: a.name,
    mime: a.mime,
    size: a.size,
    screenshot: a.screenshot,
    url: `/api/v1/admin/feedback/${id}/attachments/${a.id}`,
  }));
  if (row.f.screenshot) attachmentList.unshift({ id: "legacy", name: "screenshot.jpg", mime: "image/jpeg", size: Math.round((row.f.screenshot.length * 3) / 4), screenshot: true, url: `/api/v1/admin/feedback/${id}/screenshot` });
  return {
    ...toListItem(row as ListRow),
    page: row.f.page,
    context: row.f.context ?? {},
    client: row.f.client,
    attachmentList,
    internalNote: row.f.internalNote,
  };
}

/** The moment before which closed feedback goes: `months` calendar months before `now`. */
export function feedbackCutoff(now: Date, months: number): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/** Retention: closed feedback (done, closed) last changed before `before`, with its images. */
export async function purgeClosedFeedback(db: Db, storage: Storage, before: Date): Promise<{ count: number; images: number; oldest: Date | null; newest: Date | null }> {
  const rows = await db
    .select({ id: feedback.id, updatedAt: feedback.updatedAt })
    .from(feedback)
    .where(and(inArray(feedback.status, ["done", "closed"]), lt(feedback.updatedAt, before)));
  if (!rows.length) return { count: 0, images: 0, oldest: null, newest: null };
  const ids = rows.map((r) => r.id);
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(feedbackAttachments).where(inArray(feedbackAttachments.feedbackId, ids));
  const count = await deleteFeedback(db, storage, ids);
  const times = rows.map((r) => r.updatedAt.getTime());
  return { count, images: Number(n) || 0, oldest: new Date(Math.min(...times)), newest: new Date(Math.max(...times)) };
}

/** Removes items with their stored images (cascade removes attachments and messages from the database). */
export async function deleteFeedback(db: Db, storage: Storage, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const keys = await db.select({ key: feedbackAttachments.storageKey }).from(feedbackAttachments).where(inArray(feedbackAttachments.feedbackId, ids));
  const gone = await db.delete(feedback).where(inArray(feedback.id, ids)).returning({ id: feedback.id });
  for (const { key } of keys) await storage.remove(key).catch(() => undefined);
  return gone.length;
}

type Row = Record<string, unknown>;

/**
 * Sections of a personal data export (right of access): the person's feedback with the team's internal
 * note about it, and its images. The GitHub link stays out (a pointer into the team's own tracker).
 */
export async function feedbackExportSections(db: Db, subjectId: string): Promise<Record<string, Row[]>> {
  const own = await db
    .select({
      id: feedback.id,
      number: feedback.number,
      kind: feedback.kind,
      category: feedback.category,
      title: feedback.title,
      message: feedback.message,
      status: feedback.status,
      internalNote: feedback.internalNote,
      page: feedback.page,
      projectCode: projects.code,
      context: feedback.context,
      client: feedback.client,
      createdAt: feedback.createdAt,
    })
    .from(feedback)
    .leftJoin(projects, eq(projects.id, feedback.projectId))
    .where(eq(feedback.userId, subjectId))
    .orderBy(asc(feedback.createdAt));
  const ids = own.map((f) => f.id);
  const images = ids.length
    ? await db
        .select({
          number: feedback.number,
          name: feedbackAttachments.name,
          mime: feedbackAttachments.mime,
          size: feedbackAttachments.size,
          screenshot: feedbackAttachments.screenshot,
          createdAt: feedbackAttachments.createdAt,
          storageKey: feedbackAttachments.storageKey,
        })
        .from(feedbackAttachments)
        .innerJoin(feedback, eq(feedback.id, feedbackAttachments.feedbackId))
        .where(inArray(feedbackAttachments.feedbackId, ids))
        .orderBy(asc(feedbackAttachments.createdAt))
    : [];
  return {
    feedback: own.map(({ number, ...f }) => ({ ref: feedbackRef(number), ...f })),
    feedback_attachments: images.map(({ number, ...a }) => ({ ref: feedbackRef(number), ...a })),
  };
}

/**
 * Anonymisation (docs/features/DATA_SUBJECT_RIGHTS.md): the items stay under the pseudonym like other
 * records, but their images go (a screenshot of the page shows the person's name and e-mail), and so do
 * the browser details of the context.
 */
export async function anonymiseFeedback(db: Db, storage: Storage, subjectId: string): Promise<number> {
  const own = await db.select({ id: feedback.id, screenshot: feedback.screenshot }).from(feedback).where(eq(feedback.userId, subjectId));
  if (!own.length) return 0;
  const ids = own.map((f) => f.id);
  const files = await db.delete(feedbackAttachments).where(inArray(feedbackAttachments.feedbackId, ids)).returning({ key: feedbackAttachments.storageKey });
  for (const { key } of files) await storage.remove(key).catch(() => undefined);
  const legacy = own.filter((f) => f.screenshot).length;
  await db
    .update(feedback)
    .set({ screenshot: null, client: null, context: sql`(${feedback.context} - 'browser' - 'os' - 'screen')` })
    .where(inArray(feedback.id, ids));
  return files.length + legacy;
}
