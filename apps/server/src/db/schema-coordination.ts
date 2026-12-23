/** Model coordination (Sprint E): model sets, saved views and IDS reports. Clash tests are the Coordinate module's. */
import { sql } from "drizzle-orm";
import { bigint, primaryKey, boolean, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type {
  CostStage, CostContent, PriceEvent, FieldData, SupplyEntry, SiteEntry, EstimateData, TimelineTask, BoqRate, BoqRule, BoqOverride, BoqLink,
  DesignProposal, DesignEvent, DesignVerification, DesignStatus,
  IfcRoute, IfcScanModel, IfcScanPair, QualityRules, QualityFinding, QualityComparison, QualityAssignment,
  ClashGroupBy,
  ClashRunStats,
  ClashRunStatus,
  ClashSelection,
  ClashStatus,
  ClashType,
  IdsReportStatus,
  IdsSpecResult,
  ModelSetItem,
  ModelSetViewState,
} from "@sitekeep/shared";
import { companies, files, folders, fileVersions, issues, projects, users } from "./schema.js";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** A saved federation: IFC files (latest or pinned version each). */
export const modelSets = pgTable(
  "model_sets",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    items: jsonb("items").$type<ModelSetItem[]>().notNull().default([]),
    /** Folders (with their subfolders) whose models belong to the set automatically, latest version each. */
    folderIds: jsonb("folder_ids").$type<string[]>().notNull().default([]),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("model_sets_name").on(t.projectId, t.name)],
);

/** Saved view of a model set: camera, hidden files and class visibility / colour rules. */
export const modelSetViews = pgTable(
  "model_set_views",
  {
    id: id(),
    modelSetId: uuid("model_set_id")
      .notNull()
      .references(() => modelSets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    state: jsonb("state").$type<ModelSetViewState>().notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("model_set_views_set_idx").on(t.modelSetId)],
);

/** IDS check of one IFC version against one IDS file version. */
export const idsReports = pgTable(
  "ids_reports",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    idsVersionId: uuid("ids_version_id")
      .notNull()
      .references(() => fileVersions.id, { onDelete: "cascade" }),
    ifcVersionId: uuid("ifc_version_id")
      .notNull()
      .references(() => fileVersions.id, { onDelete: "cascade" }),
    status: text("status").$type<IdsReportStatus>().notNull().default("queued"),
    error: text("error"),
    title: text("title"),
    specs: jsonb("specs").$type<IdsSpecResult[]>().notNull().default([]),
    totals: jsonb("totals").$type<{ specs: number; passed: number; failed: number; skipped: number; elementsChecked: number }>(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("ids_reports_project_idx").on(t.projectId, t.createdAt)],
);

export const ifcScans = pgTable(
  "nni_ifc_scans",
  {
    id: id(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    routing: jsonb("routing").$type<Record<string,IfcRoute>>().notNull().default({}),
    dispatch: jsonb("dispatch").$type<{created:number; skipped:number; failed:boolean}>(),
    watchKey: text("watch_key"),
    watchUserId: uuid("watch_user_id").references(() => users.id, { onDelete: "set null" }),
    autoSourceId: uuid("auto_source_id"),
    autoKey: text("auto_key"),
    matrix: jsonb("matrix").$type<Record<string, number | null>>().notNull().default({}),
    models: jsonb("models").$type<IfcScanModel[]>().notNull(),
    type: text("type").$type<ClashType>().notNull(),
    toleranceMm: real("tolerance_mm").notNull(),
    status: text("status").$type<ClashRunStatus>().notNull().default("queued"),
    count: integer("count").notNull().default(0),
    error: text("error"),
    pairs: jsonb("pairs").$type<IfcScanPair[]>().notNull().default([]),
  },
  (t) => [
    index("nni_ifc_scans_project_idx").on(t.projectId, t.createdAt),
    uniqueIndex("nni_ifc_watch").on(t.projectId, t.watchKey),
    uniqueIndex("nni_ifc_auto").on(t.projectId, t.autoKey),
  ],
);

// Geometry actually inspected by the full IFC scan, private to verification.
export const ifcGeometry = pgTable("nni_ifc_geometry", {
  versionId: uuid("version_id").primaryKey().references(()=>fileVersions.id,{onDelete:"cascade"}),
  classes: jsonb("classes").$type<Record<string,string>>().notNull(),
});

export const ifcDecisions = pgTable("nni_ifc_decisions", {
  id: id(),
  scanId: uuid("scan_id").notNull().references(() => ifcScans.id, { onDelete: "cascade" }),
  pairIndex: integer("pair_index").notNull(),
  revision: integer("revision").notNull(),
  status: text("status").$type<"accepted" | "excluded" | "open">().notNull(),
  reason: text("reason").notNull(),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, t => [uniqueIndex("nni_ifc_decision_revision").on(t.scanId, t.pairIndex, t.revision)]);

export const qualityPolicies = pgTable("nni_quality_policies", {
  projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  rules: jsonb("rules").$type<QualityRules>().notNull(),
});

export const qualityTracks = pgTable("nni_quality_tracks", {
  fileId: uuid("file_id").primaryKey().references(() => files.id, { onDelete:"cascade" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete:"set null" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete:"set null" }),
  fromVersion: integer("from_version").notNull(),
  watching: boolean("watching").notNull(),
  assignment: jsonb("assignment").$type<QualityAssignment>(),
  ruleKey: text("rule_key").notNull(),
});

export const qualityRuns = pgTable("nni_quality_runs", {
  id: id(),
  fileId: uuid("file_id").notNull().references(() => files.id, { onDelete:"cascade" }),
  versionId: uuid("version_id").notNull().references(() => fileVersions.id, { onDelete:"cascade" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete:"set null" }),
  version: integer("version").notNull(),
  ruleKey: text("rule_key").notNull(),
  revision: integer("revision").notNull(),
  automatic: boolean("automatic").notNull(),
  score: integer("score").notNull(),
  count: integer("count").notNull(),
  findings: jsonb("findings").$type<QualityFinding[]>().notNull(),
  comparison: jsonb("comparison").$type<QualityComparison>(),
  createdAt: createdAt(),
}, t=>[uniqueIndex("nni_quality_run_version").on(t.versionId,t.ruleKey),index("nni_quality_run_file").on(t.fileId,t.version)]);

export const qualityLinks = pgTable("nni_quality_links", {
  issueId: uuid("issue_id").primaryKey().references(() => issues.id, { onDelete:"cascade" }),
  fileId: uuid("file_id").notNull().references(() => files.id, { onDelete:"cascade" }),
  key: text("finding_key").notNull(),
}, t=>[uniqueIndex("nni_quality_link_key").on(t.fileId,t.key)]);

// Design approval does not grant permission to publish files. Freeze the source,
// drawings, financial assumptions and chain when the request is submitted.
export const designPolicies = pgTable("nni_design_policies", {
  projectId: uuid("project_id").primaryKey().references(()=>projects.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull(),
  approverIds: jsonb("approver_ids").$type<string[]>().notNull(),
  lastNumber: integer("last_number").notNull().default(0),
});

export const designChanges = pgTable("nni_design_changes", {
  id: id(),
  projectId: uuid("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  number: integer("number").notNull(),
  fileId: uuid("file_id").notNull().references(()=>files.id,{onDelete:"cascade"}),
  proposal: jsonb("proposal").$type<DesignProposal>().notNull(),
  status: text("status").$type<DesignStatus>().notNull().default("review"),
  step: integer("step").notNull().default(0),
  revision: integer("revision").notNull().default(1),
  verification: jsonb("verification").$type<DesignVerification>(),
  createdAt: createdAt(),
},t=>[uniqueIndex("nni_design_number").on(t.projectId,t.number)]);

export const designEvents = pgTable("nni_design_events", {
  changeId: uuid("change_id").notNull().references(()=>designChanges.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull(),
  event: jsonb("event").$type<DesignEvent>().notNull(),
},t=>[primaryKey({columns:[t.changeId,t.revision]})]);

// The catalogue and reader list belong to the project. Budgets and manual
// assignments belong to one IFC file, even if another file uses the same IDs.
export const boqBooks = pgTable("nni_boq_books", {
  projectId: uuid("project_id").primaryKey().references(()=>projects.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull(),
  rates: jsonb("rates").$type<BoqRate[]>().notNull(),
  rules: jsonb("rules").$type<BoqRule[]>().notNull(),
  readers: jsonb("readers").$type<string[]>().notNull(),
});

export const boqModels = pgTable("nni_boq_models", {
  fileId: uuid("file_id").primaryKey().references(()=>files.id,{onDelete:"cascade"}),
  projectId: uuid("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  overrides: jsonb("overrides").$type<BoqOverride[]>().notNull(),
  budget: bigint("budget",{mode:"number"}),
},t=>[index("nni_boq_project").on(t.projectId)]);

export const boqLinks = pgTable("nni_boq_links", {
  id: id(),
  changeId: uuid("change_id").notNull().references(()=>designChanges.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull(),
  snapshot: jsonb("snapshot").$type<Omit<BoqLink,"id"|"changeId"|"revision"|"createdAt">>().notNull(),
  createdAt: createdAt(),
},t=>[uniqueIndex("nni_boq_link_revision").on(t.changeId,t.revision)]);

export const estimateBooks = pgTable("nni_estimate_books", {
  projectId: uuid("project_id").primaryKey().references(()=>projects.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull().default(0),
  editors: jsonb("editors").$type<string[]>().notNull().default([]),
  quoteFolderId: uuid("quote_folder_id").references(()=>folders.id,{onDelete:"set null"}),
  data: jsonb("data").$type<EstimateData>().notNull().default({prices:[],groups:[],works:[]}),
});

export const modelTimelines = pgTable("nni_model_timelines", {
  versionId: uuid("version_id").primaryKey().references(()=>fileVersions.id,{onDelete:"cascade"}),
  revision: integer("revision").notNull(),
  asOf: text("as_of").notNull(),
  tasks: jsonb("tasks").$type<TimelineTask[]>().notNull(),
});

export const priceEvents = pgTable("nni_price_events", {
  projectId:uuid("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  revision:integer("revision").notNull(),
  priceId:uuid("price_id").notNull(),
  event:text("event").$type<PriceEvent["event"]>().notNull(),
  price:jsonb("price").$type<PriceEvent["price"]>().notNull(),
  changedAt:timestamp("changed_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[primaryKey({columns:[t.projectId,t.revision,t.priceId]})]);

export const costRecords = pgTable("nni_cost_records", {
  id:id(),
  projectId:uuid("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  number:integer("number").notNull(),
  parentId:uuid("parent_id"),
  bookRevision:integer("book_revision").notNull(),
  revision:integer("revision").notNull(),
  stage:text("stage").$type<CostStage>().notNull(),
  title:text("title").notNull(),
  total:bigint("total",{mode:"number"}).notNull(),
  content:jsonb("content").$type<CostContent>().notNull(),
  updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
  updatedBy:text("updated_by").notNull(),
  finalizedAt:timestamp("finalized_at",{withTimezone:true}),
  finalizedBy:text("finalized_by"),
},t=>[uniqueIndex("nni_cost_number").on(t.projectId,t.number)]);

export const executionBooks=pgTable("nni_execution",{
  contractId:uuid("contract_id").primaryKey().references(()=>costRecords.id,{onDelete:"cascade"}),
  revision:integer("revision").notNull(),
  data:jsonb("data").$type<FieldData>().notNull(),
});

export const supplyBooks=pgTable("nni_supply",{
  projectId:uuid("project_id").primaryKey().references(()=>projects.id,{onDelete:"cascade"}),
  revision:integer("revision").notNull(),
  entries:jsonb("entries").$type<SupplyEntry[]>().notNull(),
});

export const siteBooks=pgTable("nni_site_quality",{
  projectId:uuid("project_id").primaryKey().references(()=>projects.id,{onDelete:"cascade"}),
  revision:integer("revision").notNull(),
  editors:jsonb("editors").$type<string[]>().notNull(),
  entries:jsonb("entries").$type<SiteEntry[]>().notNull(),
});

export const sitePhotos=pgTable("nni_site_photos",{
  id:uuid("id").primaryKey(),
  projectId:uuid("project_id").notNull().references(()=>projects.id,{onDelete:"cascade"}),
  data:text("data").notNull(),
});
