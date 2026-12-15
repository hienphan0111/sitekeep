/**
 * A bridge between projects (#207 P3, docs/features/PROJECT_BRIDGES.md): a folder, an issue or something a
 * module offers (a Platform dashboard, a Field form template's released records) of one project shared
 * read-only into another project. Off by default (system switch); made by someone who administers both
 * projects; revocable from either side; every step audited.
 */
/** The core's own kinds. */
export const BRIDGE_KINDS = ["folder", "issue"] as const;
export type CoreBridgeKind = (typeof BRIDGE_KINDS)[number];
/**
 * A core kind or a module's kind ("<module>.<thing>", e.g. "platform.dashboard", "field.forms"), which the
 * module registers through `ServerModule.bridgeKinds` / `WebModule.bridgeKinds` (SDK 0.34.0).
 */
export type BridgeKind = CoreBridgeKind | (string & {});
/** Shape of a module's kind id. */
export const MODULE_BRIDGE_KIND = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9_]*$/;

/** Options a bridge was made with (a module kind's choices, e.g. `{ statuses: ["approved"] }`). */
export type BridgeOptions = Record<string, string[]>;

export interface BridgeDto {
  id: string;
  kind: BridgeKind;
  /** The kind's name in the reader's language ("Folder", "Dashboard", "Form records"). */
  kindLabel: string;
  sourceProject: { id: string; code: string; name: string };
  targetProject: { id: string; code: string; name: string };
  /** Folder path, "#12 Title", dashboard name, form template… */
  label: string;
  /** Module kinds: the options it was made with, and a readable line of them ("Approved"). */
  options?: BridgeOptions | null;
  optionsLabel?: string | null;
  createdByName?: string;
  createdAt: string;
  revokedAt: string | null;
}

/** One choice of a module kind's option, e.g. a form status. */
export interface BridgeOptionChoiceDto {
  value: string;
  label: string;
}

/** A multiple-choice option of a module kind ("Statuses to share"). */
export interface BridgeOptionDto {
  key: string;
  label: string;
  choices: BridgeOptionChoiceDto[];
  /** Chosen when the request leaves the option out. */
  default: string[];
}

/** What a module kind offers to share from a project (its administrator's view). */
export interface BridgeKindSourcesDto {
  kind: string;
  label: string;
  sources: { id: string; label: string }[];
  options: BridgeOptionDto[];
}

export interface BridgeSourcesDto {
  folders: { id: string; path: string }[];
  issues: { id: string; number: number; title: string }[];
  /** Module kinds (only those of modules that are on). */
  kinds: BridgeKindSourcesDto[];
}

export interface BridgeFileDto {
  fileId: string;
  name: string;
  /** Path below the shared folder ("" = the folder itself). */
  path: string;
  version: number;
  revision: string | null;
  size: number;
  uploadedAt: string;
}

export interface BridgeIssueDto {
  number: number;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  comments: { author: string; body: string; createdAt: string }[];
}
