/** Bridges between projects (#207 P3; packages/shared platform/bridges.ts). */
import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { BridgeKind, BridgeOptions } from "@sitekeep/shared";
import { projects, users } from "./schema.js";

export const projectBridges = pgTable(
  "project_bridges",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sourceProjectId: uuid("source_project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    targetProjectId: uuid("target_project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").$type<BridgeKind>().notNull(),
    /** Folder id, issue id or the module kind's record (dashboard, form template) in the source project. */
    sourceId: uuid("source_id").notNull(),
    /** A module kind's options (SDK 0.34.0), e.g. `{ statuses: ["approved"] }`; null for folders and issues. */
    options: jsonb("options").$type<BridgeOptions>(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id),
  },
  (t) => [index("project_bridges_target_idx").on(t.targetProjectId), index("project_bridges_source_idx").on(t.sourceProjectId)],
);
