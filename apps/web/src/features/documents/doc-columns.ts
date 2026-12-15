/**
 * Column registry of the Dokümanlar list (#357). Every optional column of the folder table is one entry
 * here: its group in the chooser, label, width, sort and filter value, the text shown and exported, and the
 * listing data it needs (`include`, fetched only while such a column is on). Adding a column is adding an
 * entry to `buildDocColumns`; the table, the chooser, the filter row and the Excel export all read this list.
 * Pure (no React): tests import it directly.
 */
import {
  foldTr,
  type DocsExportInput,
  type DocsListInclude,
  type EffectiveAttributeDto,
  type FileDto,
  type FileMarkupCountsDto,
  type SearchNameFieldDto,
  type SecurityClassDto,
  type VersionApprovalDto,
} from "@sitekeep/shared";

export type DocColumnGroup = "general" | "identity" | "coding" | "revision" | "antet" | "version" | "security" | "relations" | "attributes";
export const DOC_COLUMN_GROUPS: readonly DocColumnGroup[] = ["general", "identity", "coding", "revision", "antet", "version", "security", "relations", "attributes"];

export type DocFilter = { kind: "text" } | { kind: "list"; options?: { value: string; label: string }[] };

/** What a cell needs besides the file: the folder, the approvals, the security classes and the label lookups. */
export interface DocCellContext {
  /** Folder state of the listed folder ("Paylaşılan"), null when the folder has none. */
  folderState: string | null;
  /** The listed folder's path ("Proje / A / B"). */
  folderPath: string;
  approval(versionId: string): VersionApprovalDto | undefined;
  securityClass(code: string | undefined): SecurityClassDto | undefined;
  cdeStatus(status: string): string;
  derivative(status: string): string;
  approvalStatus(a: VersionApprovalDto): string;
  yes: string;
  no: string;
  inherited: string;
  formatDate(iso: string): string;
  formatSize(bytes: number): string;
  /** Markup and issue counts of a file's current version (#355); loaded only while such a column is on. */
  markupCounts?(fileId: string): FileMarkupCountsDto | undefined;
}

/** Columns whose values come from the markup-counts request (#355), not from the listing. */
export const MARKUP_COUNT_KEYS = ["markups", "issues"] as const;
export const needsMarkupCounts = (keys: readonly string[]) => MARKUP_COUNT_KEYS.some((k) => keys.includes(k));

export interface DocColumn {
  key: string;
  group: DocColumnGroup;
  label: string;
  /** Header tooltip. */
  title?: string;
  /** Listing data the column needs (`?include=`). */
  include?: DocsListInclude;
  width: number;
  /** Sort key of the header; none = not sortable. */
  sortKey?: string;
  filter?: DocFilter;
  /** Filter state key (name, description and attribute filters keep the keys they had before #357). */
  filterKey?: string;
  /** Sort and list-filter value. */
  value(f: FileDto, ctx: DocCellContext): string | number | null;
  /** Text shown in the cell, used by the text filter and the export (default: the value). */
  text?(f: FileDto, ctx: DocCellContext): string;
  /** Exported as a number (Excel can sum and sort it). */
  numeric?: boolean;
  dataTour?: string;
}

type T = (key: string, opts?: Record<string, unknown>) => string;

/** Which listing data a stored column key needs; also for keys whose column is not known yet (another folder). */
export function includeOfKey(key: string): DocsListInclude | undefined {
  if (key.startsWith("nf:")) return "nameFields";
  if (key.startsWith("antet:") || key === "pageCount" || key === "antetRevision" || key === "revisionWarnings") return "antet";
  if (key === "createdBy") return "creator";
  return undefined;
}

/** `include` list for the shown keys, sorted (a stable query string, so the listing is not fetched twice). */
export function includesFor(keys: readonly string[]): DocsListInclude[] {
  return [...new Set(keys.map(includeOfKey).filter((x): x is DocsListInclude => !!x))].sort();
}

/** Built-in choice of a member who saved nothing and a project without a default: the columns of before #357. */
export function builtinDocColumns(defs: readonly EffectiveAttributeDto[]): string[] {
  return ["description", "version", ...defs.map((d) => `attr:${d.id}`), "size", "user", "date", "approval", ...MARKUP_COUNT_KEYS, "status"];
}

/**
 * The shown columns in order: the member's own choice, else the project default, else the choice the
 * member made before #357 (hidden columns, kept in this browser or users.prefs.documentsView), else the built-in one.
 */
export function resolveDocColumns(input: {
  own: string[] | null;
  projectDefault: string[] | null;
  legacyHidden?: readonly string[] | null;
  builtin: string[];
}): { keys: string[]; source: "own" | "project" | "legacy" | "builtin" } {
  if (input.own) return { keys: input.own, source: "own" };
  if (input.projectDefault) return { keys: input.projectDefault, source: "project" };
  if (input.legacyHidden?.length) return { keys: input.builtin.filter((k) => !input.legacyHidden!.includes(k)), source: "legacy" };
  return { keys: input.builtin, source: "builtin" };
}

/** Moves `key` in front of `before` (null = to the end); keys of other folders keep their places. */
export function moveDocColumn(keys: readonly string[], key: string, before: string | null): string[] {
  if (key === before) return [...keys];
  const rest = keys.filter((k) => k !== key);
  const at = before === null ? -1 : rest.indexOf(before);
  if (at < 0) rest.push(key);
  else rest.splice(at, 0, key);
  return rest;
}

/** Switches a column on (at the end) or off. */
export function toggleDocColumn(keys: readonly string[], key: string, on: boolean): string[] {
  if (on) return keys.includes(key) ? [...keys] : [...keys, key];
  return keys.filter((k) => k !== key);
}

const short = (sha: string) => sha.slice(0, 10);

/** Every column the chooser offers for this folder, in chooser order (groups, then the order within). */
export function buildDocColumns(
  t: T,
  src: { defs: readonly EffectiveAttributeDto[]; nameFields: readonly SearchNameFieldDto[]; antetKeys: readonly string[]; antetLabel(key: string): string },
): DocColumn[] {
  const textOf = (v: string | null | undefined) => v ?? "";
  const cols: DocColumn[] = [
    // ---- General (the columns before #357) ----
    { key: "description", group: "general", label: t("common:fields.description"), width: 240, sortKey: "description", filter: { kind: "text" }, filterKey: "__description", value: (f) => f.description ?? "" },
    { key: "version", group: "general", label: t("columns.version"), width: 112, sortKey: "version", numeric: true, value: (f) => f.currentVersion, text: (f) => `V${f.currentVersion}` },
    { key: "size", group: "general", label: t("common:fields.size"), width: 100, sortKey: "size", value: (f) => f.latest.size, text: (f, c) => c.formatSize(f.latest.size) },
    { key: "user", group: "general", label: t("page.columns.lastUploader"), width: 160, sortKey: "user", filter: { kind: "list" }, value: (f) => f.latest.uploadedByName ?? "" },
    { key: "date", group: "general", label: t("common:fields.date"), width: 150, sortKey: "date", dataTour: "docs-date", value: (f) => Date.parse(f.latest.uploadedAt) || 0, text: (f, c) => c.formatDate(f.latest.uploadedAt) },
    {
      key: "approval",
      group: "general",
      label: t("page.columns.approval"),
      width: 130,
      dataTour: "docs-approval",
      filter: { kind: "list" },
      value: (f, c) => {
        const a = c.approval(f.latest.id);
        return a ? c.approvalStatus(a) : "";
      },
    },
    {
      key: "status",
      group: "general",
      label: t("common:fields.status"),
      width: 150,
      value: (f, c) => [f.cdeStatus ? c.cdeStatus(f.cdeStatus) : c.folderState ?? "", f.latest.derivativeStatus !== "none" ? c.derivative(f.latest.derivativeStatus) : ""].filter(Boolean).join(" · "),
    },

    // ---- Identity ----
    { key: "documentCode", group: "identity", label: t("columns.documentCode"), width: 200, sortKey: "documentCode", filter: { kind: "text" }, value: (f) => textOf(f.documentCode) },
    { key: "extension", group: "identity", label: t("columns.extension"), width: 90, sortKey: "extension", filter: { kind: "list" }, value: (f) => f.extension.toUpperCase() },
    { key: "folderPath", group: "identity", label: t("columns.folderPath"), width: 260, sortKey: "folderPath", value: (_f, c) => c.folderPath },

    // ---- Coding: one column per naming standard field ----
    ...src.nameFields.map(
      (nf): DocColumn => ({
        key: `nf:${nf.name}`,
        group: "coding",
        label: nf.name,
        title: t("columns.codingFieldHint", { field: nf.name }),
        include: "nameFields",
        width: 110,
        sortKey: `nf:${nf.name}`,
        filter: nf.type === "list" && nf.values.length ? { kind: "list", options: nf.values.map((v) => ({ value: v.code, label: v.label ? `${v.code} · ${v.label}` : v.code })) } : { kind: "list" },
        value: (f) => f.nameFields?.[nf.name] ?? "",
      }),
    ),

    // ---- Revision and state (ISO 19650) ----
    { key: "revisionCode", group: "revision", label: t("columns.revisionCode"), width: 100, sortKey: "revisionCode", filter: { kind: "list" }, value: (f) => textOf(f.latest.revisionCode) },
    { key: "suitabilityCode", group: "revision", label: t("columns.suitabilityCode"), width: 100, sortKey: "suitabilityCode", filter: { kind: "list" }, value: (f) => textOf(f.latest.suitabilityCode) },
    {
      key: "cdeState",
      group: "revision",
      label: t("columns.cdeState"),
      title: t("columns.cdeStateHint"),
      width: 150,
      sortKey: "cdeState",
      filter: { kind: "list" },
      value: (f, c) => [c.folderState ?? "", f.cdeStatus ? c.cdeStatus(f.cdeStatus) : ""].filter(Boolean).join(" · "),
    },
    { key: "antetRevision", group: "revision", label: t("columns.antetRevision"), include: "antet", width: 120, sortKey: "antetRevision", filter: { kind: "list" }, value: (f) => textOf(f.extraction?.effectiveRevision) },
    {
      key: "revisionWarnings",
      group: "revision",
      label: t("columns.revisionWarnings"),
      include: "antet",
      width: 130,
      sortKey: "revisionWarnings",
      filter: { kind: "list" },
      value: (f, c) => (!f.extraction ? "" : f.extraction.warnings.length ? c.yes : c.no),
      text: (f, c) => (!f.extraction ? "" : f.extraction.warnings.length ? `${c.yes}: ${f.extraction.warnings.map((w) => w.message).join("; ")}` : c.no),
    },

    // ---- Title block: one column per field seen in the project ----
    ...src.antetKeys.map(
      (k): DocColumn => ({
        key: `antet:${k}`,
        group: "antet",
        label: src.antetLabel(k),
        title: t("columns.antetFieldHint", { field: src.antetLabel(k) }),
        include: "antet",
        width: 150,
        sortKey: `antet:${k}`,
        filter: { kind: "text" },
        value: (f) => f.extraction?.fields[k] ?? "",
      }),
    ),
    { key: "pageCount", group: "antet", label: t("columns.pageCount"), include: "antet", width: 90, sortKey: "pageCount", numeric: true, value: (f) => f.extraction?.pageCount ?? "" },

    // ---- Version ----
    { key: "versionComment", group: "version", label: t("columns.versionComment"), width: 220, sortKey: "versionComment", filter: { kind: "text" }, value: (f) => textOf(f.latest.comment) },
    { key: "createdBy", group: "version", label: t("columns.createdBy"), include: "creator", width: 160, sortKey: "createdBy", filter: { kind: "list" }, value: (f) => textOf(f.createdByName) },
    { key: "createdAt", group: "version", label: t("columns.createdAt"), width: 150, sortKey: "createdAt", value: (f) => Date.parse(f.createdAt) || 0, text: (f, c) => c.formatDate(f.createdAt) },
    { key: "sha256", group: "version", label: t("columns.sha256"), title: t("columns.sha256Hint"), width: 120, sortKey: "sha256", filter: { kind: "text" }, value: (f) => f.latest.sha256, text: (f) => short(f.latest.sha256) },

    // ---- Security ----
    {
      key: "securityClass",
      group: "security",
      label: t("columns.securityClass"),
      width: 150,
      sortKey: "securityClass",
      filter: { kind: "list" },
      value: (f, c) => f.securityClassName ?? c.securityClass(f.securityClass)?.name ?? f.securityClass ?? "",
      text: (f, c) => {
        const name = f.securityClassName ?? c.securityClass(f.securityClass)?.name ?? f.securityClass ?? "";
        return name && !f.securityClassOwn ? `${name} (${c.inherited})` : name;
      },
    },
    {
      key: "watermark",
      group: "security",
      label: t("columns.watermark"),
      width: 100,
      sortKey: "watermark",
      filter: { kind: "list" },
      value: (f, c) => (c.securityClass(f.securityClass)?.watermark ? c.yes : c.no),
    },

    // ---- Relations ----
    {
      key: "reviewNumber",
      group: "relations",
      label: t("columns.reviewNumber"),
      width: 160,
      sortKey: "reviewNumber",
      filter: { kind: "text" },
      value: (f, c) => c.approval(f.latest.id)?.reviewNumber ?? "",
      text: (f, c) => {
        const a = c.approval(f.latest.id);
        return a ? `#${a.reviewNumber} ${a.reviewName}` : "";
      },
    },
    {
      key: "reviewResult",
      group: "relations",
      label: t("columns.reviewResult"),
      width: 150,
      sortKey: "reviewResult",
      filter: { kind: "list" },
      value: (f, c) => {
        const a = c.approval(f.latest.id);
        return a ? c.approvalStatus(a) : "";
      },
    },
    {
      key: "reviewDate",
      group: "relations",
      label: t("columns.reviewDate"),
      width: 150,
      sortKey: "reviewDate",
      value: (f, c) => Date.parse(c.approval(f.latest.id)?.decidedAt ?? "") || "",
      text: (f, c) => {
        const at = c.approval(f.latest.id)?.decidedAt;
        return at ? c.formatDate(at) : "";
      },
    },
    {
      key: "derivative",
      group: "relations",
      label: t("columns.derivative"),
      title: t("columns.derivativeHint"),
      width: 150,
      sortKey: "derivative",
      filter: { kind: "list" },
      value: (f, c) => (f.latest.derivativeStatus === "none" ? "" : c.derivative(f.latest.derivativeStatus)),
      text: (f, c) =>
        f.latest.derivativeStatus === "none" ? "" : [c.derivative(f.latest.derivativeStatus), f.latest.derivativeError ?? ""].filter(Boolean).join(": "),
    },

    // Markups and issues of the current version (#355): a count opens the file in its viewer.
    {
      key: "markups",
      group: "relations",
      label: t("columns.markups"),
      title: t("columns.markupsHint"),
      width: 110,
      sortKey: "markups",
      numeric: true,
      value: (f, c) => c.markupCounts?.(f.id)?.markupCount || null,
    },
    {
      key: "issues",
      group: "relations",
      label: t("columns.issues"),
      title: t("columns.issuesHint"),
      width: 110,
      sortKey: "issues",
      value: (f, c) => {
        const n = c.markupCounts?.(f.id);
        return n?.issueCount ? n.openIssueCount * 100_000 + n.issueCount : null;
      },
      text: (f, c) => {
        const n = c.markupCounts?.(f.id);
        return n?.issueCount ? `${n.openIssueCount} / ${n.issueCount}` : "";
      },
    },

    // ---- Attributes of the folder ----
    ...src.defs.map(
      (d): DocColumn => ({
        key: `attr:${d.id}`,
        group: "attributes",
        label: `${d.name}${d.required ? " *" : ""}`,
        title: d.inherited ? t("page.attributeInherited") : t("page.attributeOwn"),
        width: 140,
        sortKey: `attr:${d.name}`,
        filter: d.type === "list" ? { kind: "list", options: d.options.map((o) => ({ value: o, label: o })) } : { kind: "text" },
        filterKey: d.name,
        value: (f) => f.attributes[d.name] ?? "",
      }),
    ),
  ];
  return cols;
}

export function columnText(c: DocColumn, f: FileDto, ctx: DocCellContext): string {
  if (c.text) return c.text(f, ctx);
  const v = c.value(f, ctx);
  return v === null || v === undefined ? "" : String(v);
}

/** Filter state key of a column. */
export const filterKeyOf = (c: DocColumn) => c.filterKey ?? `col:${c.key}`;

/** Choices of a list filter: the column's own, else the values found in the listed files. */
export function filterOptions(c: DocColumn, files: readonly FileDto[], ctx: DocCellContext): { value: string; label: string }[] {
  if (c.filter?.kind === "list" && c.filter.options?.length) return c.filter.options;
  const seen = new Set<string>();
  for (const f of files) {
    const v = c.value(f, ctx);
    if (v !== null && v !== "") seen.add(String(v));
  }
  return [...seen].sort((a, b) => a.localeCompare(b, "tr", { numeric: true })).map((v) => ({ value: v, label: v }));
}

/**
 * Files matching the filter row: name contains; a list column equals the chosen value; a text column
 * contains the typed text (case and Turkish letters folded).
 */
export function filterDocFiles(files: readonly FileDto[], filters: Record<string, string>, columns: readonly DocColumn[], ctx: DocCellContext): FileDto[] {
  const active = Object.entries(filters).filter(([, v]) => v.trim());
  if (!active.length) return [...files];
  const byFilterKey = new Map(columns.map((c) => [filterKeyOf(c), c]));
  return files.filter((f) =>
    active.every(([key, value]) => {
      if (key === "__name") return foldTr(f.name).includes(foldTr(value));
      const c = byFilterKey.get(key);
      if (!c) return true;
      if (c.filter?.kind === "list") return String(c.value(f, ctx) ?? "") === value;
      return foldTr(columnText(c, f, ctx)).includes(foldTr(value));
    }),
  );
}

/** The list as shown → Excel input: the name first, then the shown columns in their order. */
export function docsExportTable(name: string, nameTitle: string, shown: readonly DocColumn[], files: readonly FileDto[], ctx: DocCellContext): DocsExportInput {
  const width = (px: number) => Math.max(6, Math.min(80, Math.round(px / 7)));
  return {
    name,
    columns: [{ title: nameTitle, width: 48 }, ...shown.map((c) => ({ title: c.label, width: width(c.width) }))],
    rows: files.map((f) => [
      f.name,
      ...shown.map((c) => {
        if (c.numeric) {
          const v = c.value(f, ctx);
          return typeof v === "number" ? v : null;
        }
        return columnText(c, f, ctx) || null;
      }),
    ]),
  };
}
