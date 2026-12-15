/**
 * Module parts of the full project export (SDK 0.34.0, docs/features/PROJECT_EXPORT.md → Module parts):
 * a module with `projectExport` writes its records in open formats under `modules/<id>/`. Its entries
 * go through the same hashed ZIP writer as the core's (streamed, in SHA256SUMS and the manifest's
 * checksum list), it is counted in the Export tab's preview, and the manifest names its format version.
 *
 * Failures are never silent: a module whose `contribute` throws is written as `failed` in the manifest
 * with `modules/<id>/EXPORT-FAILED.txt` (none of its other entries), and the export's counts and
 * notification say so; an entry that throws while it is written fails the whole export, naming the module.
 */
import { PassThrough, Readable } from "node:stream";
import type { ProjectExportModuleEntry, ProjectExportModuleEstimate } from "@sitekeep/shared";
import type { ProjectExportContext, ProjectExportContributor, ProjectExportCsvCell, ProjectExportWriter } from "../sdk/module.js";
import { CSV_BOM, csvLine } from "../docintel/export.js";
import { unsafeEntryName } from "../bcf/unzip.js";
import type { EntrySum, HashedZip } from "./zip.js";

/** A module and its export part. */
export interface ExportContributorEntry {
  module: string;
  contributor: ProjectExportContributor;
}

/** Every loaded module's part, set by app/modules.ts (no import of it here: the SDK binding would cycle). */
let source: () => readonly { id: string; projectExport?: ProjectExportContributor }[] = () => [];

export function setExportContributorSource(fn: typeof source): void {
  source = fn;
}

/** Tests only: parts registered without a module package. */
const testContributors: ExportContributorEntry[] = [];

export function registerExportContributorForTests(module: string, contributor: ProjectExportContributor): () => void {
  const entry = { module, contributor };
  testContributors.push(entry);
  return () => {
    const i = testContributors.indexOf(entry);
    if (i >= 0) testContributors.splice(i, 1);
  };
}

/** The modules with an export part, by id (stable order: the package lists them in this order). */
export function exportContributors(): ExportContributorEntry[] {
  const out = new Map<string, ExportContributorEntry>();
  for (const m of source()) if (m.projectExport) out.set(m.id, { module: m.id, contributor: m.projectExport });
  for (const e of testContributors) out.set(e.module, e);
  return [...out.values()].sort((a, b) => (a.module < b.module ? -1 : a.module > b.module ? 1 : 0));
}

export const moduleFolder = (id: string) => `modules/${id}/`;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 2000);

/** The preview of every module part; a failing estimate is reported, never thrown. */
export async function estimateModuleParts(ctx: ProjectExportContext): Promise<ProjectExportModuleEstimate[]> {
  const out: ProjectExportModuleEstimate[] = [];
  for (const { module, contributor } of exportContributors()) {
    if (!contributor.estimate) {
      out.push({ id: module, items: null, bytes: 0, counts: {} });
      continue;
    }
    try {
      const e = await contributor.estimate(ctx);
      out.push({ id: module, items: e.items, bytes: Math.max(0, e.bytes || 0), counts: e.counts ?? {} });
    } catch (err) {
      out.push({ id: module, items: null, bytes: 0, counts: {}, error: errorText(err) });
    }
  }
  return out;
}

/** An entry a module declared; added to the ZIP only when the module's `contribute` succeeded. */
type Pending = (zip: HashedZip, mtime: Date) => void;

/** A CSV cell as text (objects as JSON). */
function cellText(v: ProjectExportCsvCell): string | number {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? v : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

async function* asAsync<T>(it: AsyncIterable<T> | Iterable<T>): AsyncIterable<T> {
  for await (const x of it) yield x;
}

/** The writer a module gets: collects its entries under `modules/<id>/` with their checksums and counts. */
class ModuleWriter implements ProjectExportWriter {
  readonly pending: Pending[] = [];
  readonly paths = new Set<string>();
  readonly counts: Record<string, number> = {};
  indexPath: string | null = null;

  constructor(
    private readonly module: string,
    private readonly sums: EntrySum[],
    private readonly onBytes: (n: number) => void,
  ) {}

  private full(path: string): string {
    const rel = String(path).replace(/^\/+/, "");
    const full = moduleFolder(this.module) + rel;
    if (!rel || rel.endsWith("/") || unsafeEntryName(full)) throw new Error(`module ${this.module}: invalid export path "${path}"`);
    if (this.paths.has(full)) throw new Error(`module ${this.module}: duplicate export path "${path}"`);
    this.paths.add(full);
    return full;
  }

  /** Errors while an entry is written name the module (the export fails with that message). */
  private named<T>(fn: () => T | Promise<T>): () => Promise<T> {
    return async () => {
      try {
        return await fn();
      } catch (err) {
        throw new Error(`module ${this.module}: ${errorText(err)}`);
      }
    };
  }

  private namedStream(open: () => Readable | Promise<Readable>): () => Promise<Readable> {
    const module = this.module;
    return this.named(async () => {
      const s = await open();
      // A read error mid-stream also names the module.
      const out = new PassThrough();
      s.on("error", (err) => out.destroy(new Error(`module ${module}: ${errorText(err)}`)));
      return s.pipe(out);
    });
  }

  json(path: string, make: () => unknown): void {
    this.text(path, async () => JSON.stringify(await make(), null, 1));
  }

  text(path: string, make: () => string | Promise<string>): void {
    const p = this.full(path);
    const fn = this.named(make);
    this.pending.push((zip, mtime) => zip.addLazy(p, fn, mtime));
  }

  bytes(path: string, make: () => Uint8Array | Promise<Uint8Array>, opts: { compress?: boolean } = {}): void {
    const p = this.full(path);
    const fn = this.named(async () => Buffer.from(await make()));
    this.pending.push((zip, mtime) => zip.addLazy(p, fn, mtime, opts.compress ?? true));
  }

  lines(path: string, lines: () => AsyncIterable<string> | Iterable<string>): void {
    const p = this.full(path);
    this.pending.push((zip, mtime) =>
      zip.addStream(p, this.namedStream(() => Readable.from((async function* () { for await (const l of asAsync(lines())) yield Buffer.from(l, "utf8"); })(), { objectMode: false })), { mtime }),
    );
  }

  csv(path: string, header: string[], rows: () => AsyncIterable<ProjectExportCsvCell[]> | Iterable<ProjectExportCsvCell[]>): void {
    this.lines(path, async function* () {
      yield CSV_BOM + csvLine(header);
      for await (const r of asAsync(rows())) yield csvLine(r.map(cellText));
    });
  }

  stream(path: string, open: () => Readable | Promise<Readable>, opts: { size?: number; compress?: boolean } = {}): void {
    const p = this.full(path);
    const fn = this.namedStream(open);
    this.pending.push((zip, mtime) =>
      zip.addStream(p, fn, { mtime, compress: opts.compress ?? true, ...(opts.size !== undefined && { size: opts.size }) }, (sum) => this.onBytes(sum.size)),
    );
  }

  storageFile(path: string, storageKey: string, opts: { size?: number; compress?: boolean } = {}): void {
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    const compress = opts.compress ?? !/^(png|jpe?g|gif|webp|heic|zip|pdf|mp4|docx|xlsx|pptx)$/.test(ext);
    this.stream(path, () => this.storageOpen(storageKey), { ...opts, compress });
  }

  /** Set by the runner (the module's storage). */
  storageOpen: (key: string) => Readable | Promise<Readable> = () => {
    throw new Error("no storage");
  };

  count(kind: string, n = 1): void {
    this.counts[kind] = (this.counts[kind] ?? 0) + n;
  }

  index(path: string): void {
    this.indexPath = moduleFolder(this.module) + String(path).replace(/^\/+/, "");
  }

  /** Bytes and number of the module's entries written so far (read when the manifest is made). */
  written(): { entries: number; bytes: number } {
    let entries = 0;
    let bytes = 0;
    for (const s of this.sums)
      if (this.paths.has(s.path)) {
        entries++;
        bytes += s.size;
      }
    return { entries, bytes };
  }
}

/** The manifest rows of the module parts; filled in when the manifest is made (after every module entry). */
export interface ModuleParts {
  manifest(): ProjectExportModuleEntry[];
  failures(): number;
  count(): number;
}

/**
 * Asks every module for its part and queues its entries into the ZIP (after the core's parts, before
 * README.txt and the manifest). `onBytes` counts streamed stored files in the progress.
 */
export async function addModuleParts(zip: HashedZip, ctx: ProjectExportContext, onBytes: (n: number) => void): Promise<ModuleParts> {
  const rows: { entry: Omit<ProjectExportModuleEntry, "entries" | "bytes" | "counts" | "index">; writer: ModuleWriter }[] = [];
  for (const { module, contributor } of exportContributors()) {
    const writer = new ModuleWriter(module, zip.sums, onBytes);
    writer.storageOpen = (key) => ctx.storage.get(key);
    const head = { id: module, schema: contributor.schema, version: contributor.version ?? null, folder: moduleFolder(module) };
    try {
      await contributor.contribute(ctx, writer);
      for (const add of writer.pending) add(zip, ctx.generatedAt);
      rows.push({ entry: { ...head, status: "ok", error: null }, writer });
    } catch (err) {
      const error = errorText(err);
      // Nothing of a failed module goes in but the reason, so a reader never mistakes a part for the whole.
      const failed = new ModuleWriter(module, zip.sums, onBytes);
      failed.text("EXPORT-FAILED.txt", () =>
        [
          `The "${module}" module's data could not be exported (${contributor.schema}).`,
          `Nothing else of this module is in this package. Create the export again, or ask the administrator.`,
          "",
          error,
          "",
        ].join("\r\n"),
      );
      for (const add of failed.pending) add(zip, ctx.generatedAt);
      rows.push({ entry: { ...head, status: "failed", error }, writer: failed });
    }
  }
  return {
    manifest: () =>
      rows.map(({ entry, writer }) => ({
        ...entry,
        ...writer.written(),
        counts: entry.status === "ok" ? writer.counts : {},
        index: entry.status === "ok" ? writer.indexPath : null,
      })),
    failures: () => rows.filter((r) => r.entry.status === "failed").length,
    count: () => rows.length,
  };
}
