/** Dokümanlar column registry (#357): dynamic columns, includes, choice resolution, order, filters, sort and export. */
import { describe, expect, it } from "vitest";
import type { EffectiveAttributeDto, FileDto, VersionApprovalDto } from "@sitekeep/shared";
import { i18n } from "../../src/i18n/instance";
import {
  buildDocColumns,
  builtinDocColumns,
  columnText,
  docsExportTable,
  filterDocFiles,
  filterKeyOf,
  filterOptions,
  includeOfKey,
  includesFor,
  moveDocColumn,
  needsMarkupCounts,
  resolveDocColumns,
  toggleDocColumn,
  type DocCellContext,
} from "../../src/features/documents/doc-columns";
import { sortFiles } from "../../src/features/documents/DocsGrid";

const t = i18n.getFixedT("tr", "documents") as unknown as (k: string, o?: Record<string, unknown>) => string;

const defs = [{ id: "d1", name: "Disiplin", type: "list", options: ["Mimari", "Statik"], required: false, inherited: false }] as unknown as EffectiveAttributeDto[];
const nameFields = [
  { name: "Disiplin", type: "list" as const, values: [{ code: "ARC", label: "Mimari" }, { code: "STR" }] },
  { name: "Sıra", type: "number" as const, values: [] },
];

function file(i: number, extra: Partial<FileDto> = {}): FileDto {
  return {
    id: `f${i}`,
    folderId: "fo",
    name: `S02-${i % 2 ? "STR" : "ARC"}-00${i}.pdf`,
    description: null,
    extension: "pdf",
    currentVersion: i,
    attributes: { Disiplin: i % 2 ? "Statik" : "Mimari" },
    createdAt: "2026-11-01T10:00:00Z",
    createdBy: "u1",
    latest: {
      id: `v${i}`,
      fileId: `f${i}`,
      version: i,
      size: 1000 * i,
      sha256: "abcdef0123456789abcdef",
      uploadedBy: "u1",
      uploadedAt: "2026-11-02T10:00:00Z",
      comment: `not ${i}`,
      derivativeStatus: "none",
      derivativeError: null,
      ifcSummary: null,
      suitabilityCode: "S2",
      revisionCode: `P0${i}`,
    },
    documentCode: `S02-X-00${i}`,
    cdeStatus: null,
    securityClass: "internal",
    securityClassName: "Kurum İçi",
    securityClassOwn: i === 1 ? "internal" : null,
    nameFields: { Disiplin: i % 2 ? "STR" : "ARC", Sıra: `00${i}` },
    extraction: i === 1 ? { status: "done", fields: { title: "Zemin kat" }, effectiveRevision: "P01", warnings: [], pageCount: 4 } : null,
    createdByName: "Ayşe",
    ...extra,
  } as FileDto;
}

const approval = { versionId: "v2", status: "approved", reviewId: "r1", reviewNumber: 7, reviewName: "Mimari paket", decidedAt: "2026-11-03T10:00:00Z" } as VersionApprovalDto;
const ctx: DocCellContext = {
  folderState: "Paylaşılan",
  folderPath: "Proje / Paftalar",
  approval: (id) => (id === "v2" ? approval : undefined),
  securityClass: (code) => (code === "internal" ? ({ code: "internal", name: "Kurum İçi", watermark: true } as never) : undefined),
  cdeStatus: (s) => s,
  derivative: (s) => s,
  approvalStatus: (a) => a.status,
  yes: "Evet",
  no: "Hayır",
  inherited: "klasörden",
  formatDate: (iso) => iso.slice(0, 10),
  formatSize: (b) => `${b} B`,
};

const columns = buildDocColumns(t, { defs, nameFields, antetKeys: ["scale", "title"], antetLabel: (k) => `antet ${k}` });
const col = (key: string) => columns.find((c) => c.key === key)!;

describe("column registry", () => {
  it("offers the issue's columns, the dynamic ones from the project's coding fields, title blocks and folder attributes", () => {
    const keys = columns.map((c) => c.key);
    for (const k of [
      "documentCode",
      "extension",
      "folderPath",
      "nf:Disiplin",
      "nf:Sıra",
      "revisionCode",
      "suitabilityCode",
      "cdeState",
      "antetRevision",
      "revisionWarnings",
      "antet:scale",
      "antet:title",
      "pageCount",
      "versionComment",
      "createdBy",
      "createdAt",
      "sha256",
      "securityClass",
      "watermark",
      "reviewNumber",
      "reviewResult",
      "derivative",
      "attr:d1",
    ])
      expect(keys).toContain(k);
    expect(new Set(keys).size).toBe(keys.length);
    expect(col("nf:Disiplin").group).toBe("coding");
    expect(col("revisionCode").label).toBe("Revizyon");
  });

  it("asks the listing for heavy data only when such a column is shown", () => {
    expect(includesFor(builtinDocColumns(defs))).toEqual([]);
    expect(includesFor(["version", "nf:Disiplin", "antet:title", "pageCount", "createdBy", "nf:Sıra"])).toEqual(["antet", "creator", "nameFields"]);
    // Every registry column's include matches what its stored key asks for.
    for (const c of columns) expect(includeOfKey(c.key)).toBe(c.include);
  });

  it("coding fields and CDE state have filters (required by #357)", () => {
    expect(col("nf:Disiplin").filter).toEqual({ kind: "list", options: [{ value: "ARC", label: "ARC · Mimari" }, { value: "STR", label: "STR" }] });
    expect(col("nf:Sıra").filter?.kind).toBe("list");
    expect(col("cdeState").filter?.kind).toBe("list");
    expect(filterOptions(col("nf:Sıra"), [file(1), file(2)], ctx).map((o) => o.value)).toEqual(["001", "002"]);
  });

  it("shows the values of a file", () => {
    const f1 = file(1);
    expect(columnText(col("nf:Disiplin"), f1, ctx)).toBe("STR");
    expect(columnText(col("antet:title"), f1, ctx)).toBe("Zemin kat");
    expect(columnText(col("antet:title"), file(2), ctx)).toBe("");
    expect(columnText(col("pageCount"), f1, ctx)).toBe("4");
    expect(columnText(col("sha256"), f1, ctx)).toBe("abcdef0123");
    expect(columnText(col("securityClass"), f1, ctx)).toBe("Kurum İçi");
    expect(columnText(col("securityClass"), file(2), ctx)).toBe("Kurum İçi (klasörden)");
    expect(columnText(col("watermark"), f1, ctx)).toBe("Evet");
    expect(columnText(col("cdeState"), file(2, { cdeStatus: "superseded" }), ctx)).toBe("Paylaşılan · superseded");
    expect(columnText(col("reviewNumber"), file(2), ctx)).toBe("#7 Mimari paket");
    expect(columnText(col("folderPath"), f1, ctx)).toBe("Proje / Paftalar");
  });
});

describe("choice of columns", () => {
  const builtin = builtinDocColumns(defs);
  it("own choice, then the project default, then the choice of before #357, then the built-in one", () => {
    expect(resolveDocColumns({ own: ["sha256"], projectDefault: ["version"], legacyHidden: ["size"], builtin })).toEqual({ keys: ["sha256"], source: "own" });
    expect(resolveDocColumns({ own: null, projectDefault: ["version"], legacyHidden: ["size"], builtin })).toEqual({ keys: ["version"], source: "project" });
    expect(resolveDocColumns({ own: null, projectDefault: null, legacyHidden: ["size", "attr:d1"], builtin }).keys).toEqual(["description", "version", "user", "date", "approval", "markups", "issues", "status"]);
    expect(resolveDocColumns({ own: null, projectDefault: null, legacyHidden: [], builtin })).toEqual({ keys: builtin, source: "builtin" });
  });
  it("adds, removes and moves columns; unknown keys keep their place", () => {
    const keys = ["version", "attr:other-folder", "size", "date"];
    expect(toggleDocColumn(keys, "nf:Disiplin", true)).toEqual([...keys, "nf:Disiplin"]);
    expect(toggleDocColumn(keys, "size", false)).toEqual(["version", "attr:other-folder", "date"]);
    expect(moveDocColumn(keys, "date", "version")).toEqual(["date", "version", "attr:other-folder", "size"]);
    expect(moveDocColumn(keys, "version", null)).toEqual(["attr:other-folder", "size", "date", "version"]);
    expect(moveDocColumn(keys, "version", "size")).toEqual(["attr:other-folder", "version", "size", "date"]);
  });
});

describe("filter, sort and export", () => {
  const files = [file(1), file(2), file(3)];
  it("filters by a coding field, the CDE state, text and the attribute filters of before", () => {
    expect(filterDocFiles(files, { [filterKeyOf(col("nf:Disiplin"))]: "STR" }, columns, ctx).map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(filterDocFiles(files, { Disiplin: "Mimari" }, columns, ctx).map((f) => f.id)).toEqual(["f2"]);
    expect(filterDocFiles(files, { [filterKeyOf(col("versionComment"))]: "NOT 3" }, columns, ctx).map((f) => f.id)).toEqual(["f3"]);
    expect(filterDocFiles(files, { __name: "arc" }, columns, ctx).map((f) => f.id)).toEqual(["f2"]);
    const withFlag = [file(1, { cdeStatus: "withdrawn" }), file(2)];
    expect(filterDocFiles(withFlag, { "col:cdeState": "Paylaşılan" }, columns, ctx).map((f) => f.id)).toEqual(["f2"]);
  });
  it("sorts by a registry column's value", () => {
    const by = (key: string, dir: "asc" | "desc") => sortFiles(files, { key, dir }, (f, k) => columns.find((c) => c.sortKey === k)?.value(f, ctx) ?? "").map((f) => f.id);
    expect(by("revisionCode", "desc")).toEqual(["f3", "f2", "f1"]);
    expect(by("nf:Disiplin", "asc")).toEqual(["f2", "f1", "f3"]);
    // Empty values stay at the bottom.
    expect(by("antet:title", "desc")).toEqual(["f1", "f2", "f3"]);
  });
  it("exports the name, then the shown columns in their order", () => {
    const shown = ["nf:Disiplin", "version", "sha256", "pageCount"].map(col);
    const out = docsExportTable("Paftalar", "Ad", shown, [file(1), file(2)], ctx);
    expect(out.name).toBe("Paftalar");
    expect(out.columns.map((c) => c.title)).toEqual(["Ad", "Disiplin", "Versiyon", "SHA-256", "Sayfa"]);
    expect(out.rows).toEqual([
      ["S02-STR-001.pdf", "STR", 1, "abcdef0123", 4],
      ["S02-ARC-002.pdf", "ARC", 2, "abcdef0123", null],
    ]);
  });
});

describe("markup and issue columns (#355)", () => {
  const counts = new Map([["f1", { fileId: "f1", versionId: "v1", markupCount: 2, draftMarkupCount: 1, issueCount: 3, openIssueCount: 1 }]]);
  const withCounts: DocCellContext = { ...ctx, markupCounts: (id) => counts.get(id) };
  it("are relation columns, on by default, read from their own request and exported", () => {
    expect(col("markups").group).toBe("relations");
    expect(col("issues").label).toBe("Sorunlar");
    expect(builtinDocColumns(defs)).toEqual(expect.arrayContaining(["markups", "issues"]));
    expect(includesFor(["markups", "issues"])).toEqual([]);
    expect(needsMarkupCounts(["version", "issues"])).toBe(true);
    expect(needsMarkupCounts(["version"])).toBe(false);
    const out = docsExportTable("P", "Ad", [col("markups"), col("issues")], [file(1), file(2)], withCounts);
    expect(out.columns.map((c) => c.title)).toEqual(["Ad", "İşaretlemeler", "Sorunlar"]);
    expect(out.rows).toEqual([
      ["S02-STR-001.pdf", 2, "1 / 3"],
      ["S02-ARC-002.pdf", null, null],
    ]);
    // Without the counts (columns off) the cells are empty.
    expect(columnText(col("issues"), file(1), ctx)).toBe("");
  });
});
