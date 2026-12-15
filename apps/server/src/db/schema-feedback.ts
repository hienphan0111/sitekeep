/**
 * In-app feedback ("Geri bildirim", docs/features/FEEDBACK.md) and the self-hosted usage count (#207 §11).
 *
 * feedback              one report or suggestion from a signed-in person: kind, category, title,
 *                       description, the page pattern and path, the project it was sent from, the
 *                       browser context shown to the person before sending; status, an internal note
 *                       and an optional GitHub issue link set by system administrators. `number` is
 *                       how the team refers to a record ("GB-0042"). The sender never sees it again.
 * feedback_attachments  images (picked, pasted or a screenshot of the page) in the file storage.
 * usage_counts          page views and exits per day and page pattern ("projects/:id/issues"). No user, no
 *                       project, no time of day: counts only. Written only while Gizlilik Merkezi → Kullanım
 *                       Ölçümü is on (off by default).
 */
import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { FeedbackCategory, FeedbackContext, FeedbackKind, FeedbackStatus } from "@sitekeep/shared";
import { projects, users } from "./schema.js";

export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    /** Reference number shown to the person ("GB-0042"). */
    number: serial("number").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").$type<FeedbackKind>().notNull().default("idea"),
    category: text("category").$type<FeedbackCategory>().notNull().default("other"),
    title: text("title"),
    /** The page pattern the message was sent from ("projects/:id/issues"). */
    page: text("page").notNull(),
    /** The description. */
    message: text("message").notNull(),
    /** The project the person was in, when they could open it. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    /** Browser, screen, language, path and app version, as shown before sending. */
    context: jsonb("context").$type<FeedbackContext & { serverVersion?: string | null }>().notNull().default({}),
    /** Messages sent before attachments existed: one JPEG data URL. New messages use feedback_attachments. */
    screenshot: text("screenshot"),
    /** Older messages: browser and screen size ("Chrome 142 · 1280×720"). */
    client: text("client"),
    status: text("status").$type<FeedbackStatus>().notNull().default("new"),
    /** A GitHub issue the team links the item to (a URL; nothing calls GitHub). */
    githubUrl: text("github_url"),
    /** The team's internal note (system administrators only). */
    internalNote: text("internal_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("feedback_created_idx").on(t.createdAt),
    index("feedback_user_idx").on(t.userId),
    index("feedback_status_idx").on(t.status),
    uniqueIndex("feedback_number_idx").on(t.number),
  ],
);

export const feedbackAttachments = pgTable(
  "feedback_attachments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    feedbackId: uuid("feedback_id")
      .notNull()
      .references(() => feedback.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    screenshot: boolean("screenshot").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("feedback_attachments_feedback_idx").on(t.feedbackId)],
);

export const usageCounts = pgTable(
  "usage_counts",
  {
    day: date("day").notNull(),
    page: text("page").notNull(),
    views: integer("views").notNull().default(0),
    /** Sessions whose last page this was (the tab closed or the app was left here). */
    exits: integer("exits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.page] })],
);
