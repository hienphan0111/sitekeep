import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { BimImport, BimSection } from "@sitekeep/shared";
import { badRequest, HttpError } from "../core/platform/http.js";
import { extractPdfText, PdfReadError } from "../docintel/extract.js";
import { currentLanguage, msg, tFor } from "../i18n/index.js";
import { scannedPages, searchOcrLimits } from "../previews/search-ocr.js";
import { pdfPageStrings } from "../previews/service.js";
import { OCR_MAX_PAGES, ocrPdfPages } from "../sheets/ocr.js";
import type { WordSource } from "./bim-extract-word-worker.js";

export const BIM_IMPORT_MAX_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 120;
const MAX_TEXT = 240_000;
const MAX_BODY = 20_000;
const tooLarge = () => new HttpError(413, "bim_import_limit", msg("cde:bim.importLimit"));
const invalid = () => badRequest(msg("cde:bim.importInvalid"));
type Part = Pick<BimSection, "title" | "body">;

function readWord(bytes: Buffer): Promise<WordSource> {
  const extension = path.extname(fileURLToPath(import.meta.url));
  const worker = new Worker(new URL("./bim-extract-word-worker" + extension, import.meta.url), {
    workerData: { bytes, maxText: MAX_TEXT }, resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  return new Promise<WordSource>((resolve, reject) => {
    const timer = setTimeout(() => reject(invalid()), 15_000);
    worker.once("message", (r: { data?: WordSource; error?: string }) => {
      if (r.data) resolve(r.data);
      else reject(r.error === "limit" ? tooLarge() : invalid());
    });
    worker.once("error", () => reject(invalid()));
    worker.once("exit", () => { clearTimeout(timer); reject(invalid()); });
  }).finally(() => { void worker.terminate(); });
}

async function wordParts(bytes: Buffer, warnings: string[]): Promise<Part[]> {
  const { paragraphs, hasImages } = await readWord(bytes);
  if (hasImages) warnings.push("embeddedImages");
  const parts: Part[] = [];
  const numbered = /^((?:Điều|Chương|Mục|Article|Section|Madde)\s+\d+|\d{1,3}(?:\.\d{1,3}){0,8}[.)]|\d{1,3}(?:\.\d{1,3}){1,8})[:.]?\s+/iu;
  let title = "";
  const lines: string[] = [];
  const flush = () => {
    if (title || lines.length) parts.push({ title: title || "§ 1", body: lines.join("\n") || title });
    title = "";
    lines.length = 0;
  };
  for (const { text, heading } of paragraphs) {
    if (heading && text.length <= 160 && !/[\n\t]/.test(text)) {
      flush();
      title = text;
    } else {
      // A numbered paragraph may itself contain a requirement. Keep its exact
      // wording in the body so a proposed rule can cite it verbatim.
      const number = !text.includes("\t") && numbered.exec(text);
      if (number && number[1]!.length <= 160) {
        flush();
        const label = text.slice(number[0].length).split("\n",1)[0]!.trim();
        title = label && label.length<=160 ? label : number[1]!;
      }
      lines.push(text);
    }
  }
  flush();
  return parts;
}

async function pdfParts(bytes: Buffer, ocr: boolean, warnings: string[]): Promise<Part[]> {
  const parsed = await extractPdfText({ data: bytes }, { maxPages: MAX_PAGES, timeoutMs: 20_000 });
  if (parsed.pageCount > MAX_PAGES) throw tooLarge();
  const scans = scannedPages(parsed);
  const limits = searchOcrLimits();
  if (ocr && scans.length && bytes.length <= limits.megabytes * 1024 * 1024) {
    // The existing local OCR worker requires a filename. Never use a client path.
    const dir = await mkdtemp(path.join(tmpdir(), "bim-ocr-"));
    try {
      const file = path.join(dir, "source.pdf");
      await writeFile(file, bytes, { mode: 0o600 });
      const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
      const results = await ocrPdfPages(file, scans.map(n => ({ n, box })), undefined, {
        quotation: true, // bundled Vietnamese + English
        maxPages: Math.min(4, limits.pages, OCR_MAX_PAGES),
        deadline: Date.now() + Math.min(30, limits.seconds) * 1000,
      });
      for (const page of parsed.pages) {
        const result = results.get(page.n);
        if (result?.items.length) page.items = result.items;
      }
      if ([...results.values()].some(r => r.items.length)) warnings.push("ocrUsed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const page = tFor(currentLanguage())("docintel:columns.page");
  const parts = pdfPageStrings(parsed).map((text, i) => ({
    title: page + " " + parsed.pages[i]!.n, body: text.replace(/\0/g, "").trim(),
  })).filter(p => p.body);
  if (parts.length < parsed.pageCount) warnings.push("missingPages");
  return parts;
}

/** Prefer complete paragraphs and words. Never cut a surrogate pair at the section limit. */
function split(part: Part): Part[] {
  const parts: Part[] = [];
  let rest = part.body;
  while (rest.length > MAX_BODY) {
    let end = rest.lastIndexOf("\n", MAX_BODY);
    if (end < 16_000) end = rest.lastIndexOf(" ", MAX_BODY);
    if (end < 16_000) end = MAX_BODY;
    if (/[\ud800-\udbff]/.test(rest[end - 1]!)) end--;
    parts.push({ title: part.title, body: rest.slice(0, end) });
    rest = rest.slice(end).trimStart();
  }
  if (rest) parts.push({ title: part.title, body: rest });
  return parts;
}

function sectionsOf(parts: Part[], warnings: string[]): BimSection[] {
  if (!parts.length) throw badRequest(msg("cde:bim.importEmpty"));
  if (parts.reduce((n, p) => n + p.body.length + p.title.length, 0) > MAX_TEXT) throw tooLarge();
  let sections = parts.flatMap(split);
  if (sections.length > 40) {
    // Keep original titles/page numbers inside the body. Group into <=20 blocks,
    // leaving room for further splits of oversized groups instead of truncating.
    warnings.push("groupedSections");
    const groupSize = Math.ceil(parts.length / 20);
    sections = [];
    for (let i = 0; i < parts.length; i += groupSize) {
      const group = parts.slice(i, i + groupSize);
      const body = group.map(s => "[" + s.title + "]\n" + s.body).join("\n\n");
      sections.push(...split({ title: group[0]!.title, body }));
    }
    if (sections.length > 40) throw tooLarge();
  }
  return sections.map((s, i) => ({ ...s, id: "source-" + (i + 1) }));
}

/** Return editable source text only. The caller enforces access and project/instance OCR settings. */
export async function extractBimSections(bytes: Buffer, filename: string, opts: { ocr?: boolean } = {}): Promise<BimImport> {
  if (bytes.length > BIM_IMPORT_MAX_BYTES) throw tooLarge();
  const warnings: string[] = [];
  try {
    let parts: Part[];
    if (/\.docx$/i.test(filename) && bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50) {
      parts = await wordParts(bytes, warnings);
    } else if (/\.pdf$/i.test(filename) && bytes.toString("latin1", 0, 5) === "%PDF-") {
      parts = await pdfParts(bytes, !!opts.ocr, warnings);
    } else throw invalid();
    return { sections: sectionsOf(parts, warnings), warnings };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof PdfReadError) throw badRequest(error.msg);
    throw invalid();
  }
}
