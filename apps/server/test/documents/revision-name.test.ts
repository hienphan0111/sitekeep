/**
 * The revision suggested as a free-form attribute (no revision attribute defined) is named in the
 * reader's language, or after the revision attribute the file already has; never a fixed Turkish
 * "Revizyon" in English projects.
 */
import { describe, expect, it } from "vitest";
import type { RevisionInfo } from "@sitekeep/shared";
import { suggestAttributes, type SuggestInput } from "../../src/docintel/suggest.js";
import { isRevisionTableRowChange } from "../../src/doccompare/text-diff.js";
import { tFor } from "../../src/i18n/index.js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analyzeAntet } from "../../src/docintel/antet.js";
import { extractPdfText } from "../../src/docintel/extract.js";
import { detectRevision } from "../../src/docintel/revision.js";

const revision: RevisionInfo = {
  value: "P02",
  source: "filename",
  confidence: 0.6,
  candidates: [{ value: "P02", source: "filename", raw: "_P02" }],
};

const input = (over: Partial<SuggestInput>): SuggestInput => ({
  standard: null,
  fileName: "plan_P02.pdf",
  antet: null,
  revision,
  folderNames: [],
  attributeDefs: [],
  ...over,
});

describe("free-form revision attribute name", () => {
  it("is in the reader's language", () => {
    expect(suggestAttributes(input({ lang: "en" }))).toEqual([expect.objectContaining({ name: "Revision", value: "P02", freeForm: true })]);
    expect(suggestAttributes(input({ lang: "tr" }))).toEqual([expect.objectContaining({ name: "Revizyon", value: "P02", freeForm: true })]);
  });

  it("keeps the revision attribute a file already has (existing Turkish projects)", () => {
    const r = suggestAttributes(input({ lang: "en", currentAttributes: { Revizyon: "P01", Kat: "1" } }));
    expect(r).toEqual([expect.objectContaining({ name: "Revizyon", value: "P02" })]);
    expect(r[0]!.explanation).toContain("Revizyon");
  });

  it("uses a defined revision attribute, in any language", () => {
    for (const name of ["Revizyon", "REVİZYON", "Revision", "Rev No"])
      expect(suggestAttributes(input({ lang: "en", attributeDefs: [{ name, type: "text" } as SuggestInput["attributeDefs"][number]] }))).toEqual([
        expect.objectContaining({ name, value: "P02", freeForm: false }),
      ]);
  });
});

describe("revision table row change", () => {
  it("is recognised in every interface language", () => {
    for (const lang of ["en", "tr"])
      expect(isRevisionTableRowChange({ key: null, label: tFor(lang)("doccompare:antet.revisionTableRow") })).toBe(true);
    expect(isRevisionTableRowChange({ key: "revision", label: "Revizyon" })).toBe(false);
  });
});

describe("title-block revision keeps the ISO 19650 minor part", () => {
  it("reads 'REV P01.03' as P01.03 (detected revision P01, the full code in the evidence)", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([1190, 842]);
    const put = (text: string, x: number, y: number, size = 8) => page.drawText(text, { x, y, size, font });
    put("PAFTA ADI", 860, 196, 6);
    put("ZEMIN KAT PLANI", 860, 184, 10);
    put("REV", 1000, 100, 6);
    put("P01.03", 1000, 88, 10);
    const antet = analyzeAntet(await extractPdfText({ data: new Uint8Array(await doc.save()) }), "en");
    expect(antet.fields.find((f) => f.key === "revision")).toMatchObject({ value: "P01.03" });
    const rev = detectRevision(antet, "wrong-name.pdf");
    expect(rev).toMatchObject({ value: "P01", source: "antet" });
    expect(rev.candidates[0]!.raw).toContain("P01.03");
  });
});
