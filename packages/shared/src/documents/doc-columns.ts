/**
 * Documents list columns (#357): the chooser's column keys as stored per user and project, the optional
 * data a folder listing adds only when its columns are on (`?include=`), and the Excel export input.
 */
import type { SearchNameFieldDto } from "./search.js";
import type { ExtractionStatus, RevisionWarning } from "./docintel.js";

/**
 * Extra data of `GET /projects/:pid/folders/:fid/contents?include=a,b`. Without `include` the listing is
 * exactly what it was before #357, so a large folder costs nothing more while these columns are off.
 * - nameFields: the naming standard fields read from each name (files.name_fields)
 * - antet: what was read from the title block of the current version (doc_extractions), page count
 * - creator: name of the person who first uploaded the file
 */
export const DOCS_LIST_INCLUDES = ["nameFields", "antet", "creator"] as const;
export type DocsListInclude = (typeof DOCS_LIST_INCLUDES)[number];

/** `include` query value → known includes (unknown names are ignored). */
export function parseDocsListIncludes(raw: unknown): Set<DocsListInclude> {
  const out = new Set<DocsListInclude>();
  const text = Array.isArray(raw) ? raw.join(",") : typeof raw === "string" ? raw : "";
  for (const part of text.split(","))
    if ((DOCS_LIST_INCLUDES as readonly string[]).includes(part.trim())) out.add(part.trim() as DocsListInclude);
  return out;
}

/** The current version's title block as a list column shows it (include=antet). */
export interface FileExtractionDto {
  status: ExtractionStatus;
  /** Title-block values by field key (AntetFieldKey). */
  fields: Record<string, string>;
  /** Revision recorded for the version (read from the title block, else the attribute). */
  effectiveRevision: string | null;
  warnings: RevisionWarning[];
  pageCount: number | null;
}

/** Columns that are always shown and never stored. */
export const DOC_FIXED_COLUMNS = ["check", "name"] as const;
/** Most columns a stored choice keeps. */
export const DOC_COLUMNS_MAX = 200;
const KEY_MAX = 200;

/**
 * A stored column choice made safe: strings only, trimmed, no control characters, no fixed column,
 * each key once, in the given order, at most DOC_COLUMNS_MAX.
 */
export function cleanDocColumns(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const key = raw.trim();
    if (!key || key.length > KEY_MAX || /[\x00-\x1f]/.test(key)) continue;
    if ((DOC_FIXED_COLUMNS as readonly string[]).includes(key) || out.includes(key)) continue;
    out.push(key);
    if (out.length >= DOC_COLUMNS_MAX) break;
  }
  return out;
}

/** GET /projects/:pid/documents-columns: the caller's choice, the project default and the dynamic column sources. */
export interface DocumentsColumnsDto {
  /** The caller's own shown columns in order; null = none saved (the project default applies). */
  columns: string[] | null;
  /** Set by a project administrator; null = the built-in default. */
  projectDefault: string[] | null;
  /** The caller may save the project default (project administrator). */
  canSetDefault: boolean;
  /** Naming standard fields used in the project: one column each ("nf:<name>"). */
  nameFields: SearchNameFieldDto[];
  /** Title-block field keys read in the project's PDFs: one column each ("antet:<key>"). */
  antetKeys: string[];
}

export type DocsExportCell = string | number | null;

/** POST /projects/:pid/documents/export: the list as shown (columns in order) → .xlsx. */
export interface DocsExportInput {
  /** File name without extension (the folder name). */
  name: string;
  columns: { title: string; width?: number }[];
  rows: DocsExportCell[][];
}
