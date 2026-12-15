/**
 * Server module contract (docs/modules/README.md). A module (ee/<id>, later its own package) adds
 * migrations, routes, report datasets, reminders and task sources to the core through one object.
 * The core loads modules by package name in app/modules.ts and never imports their code.
 */
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import type { MyTaskDto, ProjectExportScope } from "@sitekeep/shared";
import type { ResolvedDeps } from "../app/deps.js";
import type { Db } from "../db/index.js";
import type { AuthUser, FolderTree, ProjectAccess } from "../core/security/access.js";
import type { Storage } from "../core/platform/storage.js";
import type { DevContext } from "../dev/context.js";
import type { JobQueue } from "../jobs/queue.js";
import type { ModelFormat } from "../files/model-formats.js";
import type { BridgeKindProvider } from "../bridges/kinds.js";

/** "Görevlerim": open workflow steps of the module's records waiting for `user` in `projects`. */
export type TaskSource = (db: Db, user: AuthUser, projects: { id: string; code: string; name: string }[], now: number) => Promise<MyTaskDto[]>;

/** A developer tool (cde_dev_*, CDE_DEV_TOOLS=1): arguments already validated by @sitekeep/cde-tools. */
export type DevRunner = (ctx: DevContext, args: Record<string, unknown>) => Promise<unknown>;

/** Reminders sent by one run. */
export interface ReminderCounts {
  dueSoon: number;
  overdue: number;
}

export interface ServerModule {
  /** Product id: "cost", "manage" … (docs/product/SITEKEEP_SURUMLER_VE_MODULLER.md). */
  id: string;
  /**
   * The module's Drizzle migrations folder (absolute). Applied after the core's, with their own
   * journal table drizzle.__drizzle_migrations_<id>.
   */
  migrations?: string;
  /**
   * The module's texts (absolute folder): `<language>/<namespace>.json`, merged into the core's
   * namespaces at start-up (i18n/index.ts registerLocaleFolder). Its English files give the keys
   * their types through the module's own `SiteKeep.ServerResources` declaration.
   */
  locales?: string;
  /** Registers the module's HTTP routes under /api/v1. */
  routes?(api: FastifyInstance, deps: ResolvedDeps): Promise<void>;
  /** Registers routes outside /api/v1 (own authentication: MCP endpoint, WOPI host). */
  rootRoutes?(app: FastifyInstance, deps: ResolvedDeps): Promise<void>;
  /**
   * Background work started with the server after the job queue (schedulers, interrupted jobs);
   * returns the function that stops it on shutdown (index.ts). Not called in tests.
   */
  start?(ctx: { db: Db; jobs: JobQueue; log(message: string, error?: unknown): void }): Promise<() => void>;
  /** Developer tools the module answers (dev/routes.ts), by MCP tool name. */
  devTools?: Record<string, DevRunner>;
  /** Called by the daily / periodic reminder run (workflow/reminders.ts). */
  reminders?(db: Db, now: Date): Promise<ReminderCounts>;
  /** Contributes to the user's task list (workflow/routes/notifications.ts). */
  taskSources?: TaskSource[];
  /**
   * Model formats the module converts to IFC (Connect: Revit .rvt): versions of such files get a viewer
   * derivative like IFC uploads (files/model-formats.ts, docs/features/MODEL_FORMATS.md). Only while the
   * module is on. The web module lists the same extensions in `modelExtensions`.
   */
  modelFormats?: ModelFormat[];
  /** The module's tables, by export name: for developer tools (demo data, load scripts), not for features. */
  tables?: Record<string, unknown>;
  /**
   * Steps the module adds to the project set-up wizard (SDK 0.23.0, docs/modules/README.md → Set-up
   * wizard steps): the web module shows the step (`WebModule.projectSetupSteps`, same `id`), its value
   * travels in the request's `extensions[id]`, the dry run asks `check` and creating the project calls
   * `apply` once the project exists. Only while the module is on.
   */
  projectSetup?: ProjectSetupExtension[];
  /**
   * What else a project administrator may share read-only into another project through a bridge (SDK 0.34.0,
   * docs/features/PROJECT_BRIDGES.md → Module kinds): Platform a dashboard, Field a form template's released
   * records. The core makes, lists, revokes and audits the bridge; the module serves the reading routes under
   * `/projects/:pid/bridges/:bid/…`, opening the bridge with `openBridge`. Only while the module is on.
   */
  bridgeKinds?: BridgeKindProvider[];
  /**
   * The module's part of the full project export (SDK 0.34.0, docs/features/PROJECT_EXPORT.md → Module
   * parts): its records in open formats under `modules/<id>/`, with its own format version in the
   * manifest, in the checksums and in the size preview. Called for every loaded module, also one whose
   * licence lapsed (the data belongs to the client). A module without it is simply absent.
   */
  projectExport?: ProjectExportContributor;
}

/** What a module's export part sees: who asked, what they may see, and the files already in the package. */
export interface ProjectExportContext {
  db: Db;
  storage: Storage;
  /** The requester's access (read again when the job runs). */
  access: ProjectAccess;
  /**
   * `full` (system administrator): everything of the project. `visible` (project administrator): what
   * the person can see on their screens; apply the module's own visibility rules with `access`, and
   * `canSeeFolder` for anything tied to a folder or file (it applies folder permissions and the task-team
   * WIP rule exactly as for the core's files).
   */
  scope: ProjectExportScope;
  tree: FolderTree;
  canSeeFolder(folderId: string): boolean;
  /** Path of a file version in the package (`files/…`), null when the version is not in it (hidden or deleted). */
  versionPath(versionId: string): string | null;
  /** Language of the requester (README, CSV headers). */
  lang: string;
  generatedAt: Date;
}

/** A cell of a CSV row: null and undefined are empty, objects are written as JSON. */
export type ProjectExportCsvCell = string | number | boolean | null | undefined | object;

/**
 * Adds entries under `modules/<id>/` (paths are relative to that folder, "/" separated, no ".."). Every
 * entry is produced when the ZIP writer reaches it, one after the other, so build each one inside its
 * function (read from the database there, stream large ones) instead of holding the whole part in
 * memory. A function that throws fails the whole export with the module's name in the message.
 */
export interface ProjectExportWriter {
  json(path: string, make: () => unknown): void;
  text(path: string, make: () => string | Promise<string>): void;
  bytes(path: string, make: () => Uint8Array | Promise<Uint8Array>, opts?: { compress?: boolean }): void;
  /** Text written piece by piece (JSON Lines, large JSON arrays). */
  lines(path: string, lines: () => AsyncIterable<string> | Iterable<string>): void;
  /** CSV (UTF-8 with BOM, RFC 4180 quoting, CRLF), rows produced piece by piece. */
  csv(path: string, header: string[], rows: () => AsyncIterable<ProjectExportCsvCell[]> | Iterable<ProjectExportCsvCell[]>): void;
  stream(path: string, open: () => Readable | Promise<Readable>, opts?: { size?: number; compress?: boolean }): void;
  /** A stored object copied as it is (photos, attachments); `size` counts in the progress. */
  storageFile(path: string, storageKey: string, opts?: { size?: number; compress?: boolean }): void;
  /** Adds to a count of the manifest (`modules[].counts[kind]`); may also be called inside an entry's function (the manifest is written last). */
  count(kind: string, n?: number): void;
  /** The module's index file (manifest `modules[].index`), relative like the other paths. */
  index(path: string): void;
}

/** What the export would hold (the Export tab's preview and the size check). Keep it cheap: counts only. */
export interface ProjectExportEstimate {
  /** Records (forms, programme versions, dashboards …); null when unknown. */
  items: number | null;
  /** Bytes of stored objects the module would copy (`storageFile`). */
  bytes: number;
  counts?: Record<string, number>;
}

export interface ProjectExportContributor {
  /** The format of the module's folder, e.g. "sitekeep.field-export/1"; bump when a field changes meaning or is removed. */
  schema: string;
  /** Version of the module package (manifest `modules[].version`). */
  version?: string;
  estimate?(ctx: ProjectExportContext): Promise<ProjectExportEstimate>;
  /**
   * Declares the module's entries (after the core's parts, before the manifest). A throw here leaves the
   * module's entries out and marks it `failed` in the manifest (with `modules/<id>/EXPORT-FAILED.txt`);
   * the requester is told. Nothing declared before the throw is written.
   */
  contribute(ctx: ProjectExportContext, out: ProjectExportWriter): Promise<void>;
}

/** What a set-up wizard step of a module sees on the server. */
export interface ProjectSetupContext {
  db: Db;
  user: AuthUser;
  /** The step's value as the web module sent it (not validated by the core). */
  value: unknown;
  /** Language of the requester (messages, notes). */
  lang: string;
  /** Project language. */
  language: string;
  /**
   * The project's folders by template path ("01-SHARED", "01-SHARED/ARC") with their ISO 19650
   * state (own or inherited; null outside the state folders). In the dry run the ids are null.
   */
  folders: { path: string; id: string | null; state: "wip" | "shared" | "published" | "archived" | null }[];
}

export interface ProjectSetupApplyContext extends ProjectSetupContext {
  deps: ResolvedDeps;
  projectId: string;
  projectCode: string;
}

/** The outcome of a module step after the project was created (shown in the wizard's report, audited). */
export interface ProjectSetupOutcome {
  status: "applied" | "partial" | "skipped" | "failed";
  /** Plain lines in the requester's language. */
  notes?: string[];
}

export interface ProjectSetupExtension {
  /** "connect.autodesk": the key in the request's `extensions` and the web step's id. */
  id: string;
  /** Problems of the value (block creating) and warnings (shown), in `lang`. */
  check?(ctx: ProjectSetupContext): Promise<{ errors: string[]; warnings: string[] }>;
  /** After the project exists (outside its transaction). A throw is reported as failed; the project stays. */
  apply(ctx: ProjectSetupApplyContext): Promise<ProjectSetupOutcome>;
}

export function defineServerModule(m: ServerModule): ServerModule {
  return m;
}
