/**
 * The mesh quantities written during a conversion (measured from the meshes the Fragments importer
 * tessellates, in one thread or beside the index in a second one) equal those of a separate
 * tessellation (the index-only path, meshQuantities in ifc-worker.ts), for every IFC fixture:
 * same elements, same numbers, same order. The 391 MB Revit IFC of the live server gave the same
 * result (docs/server/jobs.md#model-conversions).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { runIfcWorker } from "../../src/jobs/queue.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, "../fixtures");
const dir = mkdtempSync(path.join(os.tmpdir(), "sk-conv-q-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const read = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown> & { meshQ?: object; measure?: object; meshQV?: number };

describe("mesh quantities from the conversion", () => {
  for (const name of readdirSync(fixtures).filter((f) => f.endsWith(".ifc"))) {
    it(`equal a separate tessellation: ${name}`, async () => {
      const input = path.join(fixtures, name);
      const base = path.join(dir, name);
      await runIfcWorker(input, null, 120_000, `${base}.alone.json`, 48);
      const seq = await runIfcWorker(input, `${base}.seq.frag`, 120_000, `${base}.seq.json`, 48);
      const par = await runIfcWorker(input, `${base}.par.frag`, 120_000, `${base}.par.json`, 48, { parallel: true });
      expect(par.parallel).toBe(true);
      const alone = read(`${base}.alone.json`);
      for (const other of [read(`${base}.seq.json`), read(`${base}.par.json`)]) {
        expect(other.meshQV).toBe(alone.meshQV);
        expect(other.meshQ).toEqual(alone.meshQ);
        expect(other.measure).toEqual(alone.measure);
        expect(Object.keys(other.measure ?? {})).toEqual(Object.keys(alone.measure ?? {}));
        // The rest of the index is the same too.
        expect({ ...other, meshQ: undefined, measure: undefined }).toEqual({ ...alone, meshQ: undefined, measure: undefined });
      }
      // The viewer file: raw Fragments, brotli once, in both modes.
      expect(seq.viewer?.encoding).toBe("br");
      const raw = brotliDecompressSync(readFileSync(`${base}.seq.frag`));
      expect(raw.length).toBe(seq.viewer!.size);
      expect(raw[0]).not.toBe(0x78); // not deflated any more
      expect(brotliDecompressSync(readFileSync(`${base}.par.frag`)).length).toBe(par.viewer!.size);
    }, 120_000);
  }
});
