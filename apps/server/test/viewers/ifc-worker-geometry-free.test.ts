/**
 * Every geometry the IFC worker reads from web-ifc is freed in the same loop. web-ifc's WebAssembly heap is capped
 * at 4 GB; a geometry left undeleted per mesh piece filled it on big Revit models (piles of 20k points) and the
 * conversion failed with a bare WebAssembly.Exception ("IFC reader error"). The worker runs on import, so this
 * reads its source.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../src/jobs/ifc-worker.ts"), "utf8");

describe("ifc worker geometry", () => {
  it("deletes each geometry it reads with api.GetGeometry", () => {
    const reads = [...source.matchAll(/const (\w+) = api\.GetGeometry\(/g)];
    expect(reads.length).toBeGreaterThanOrEqual(2);
    for (const read of reads) {
      // The rest of the loop body that read it: up to the loop's closing brace.
      const after = source.slice(read.index!);
      const body = after.slice(0, after.search(/\n {6}\}\n/));
      expect(body, `geometry read at offset ${read.index} is not deleted`).toContain(`${read[1]}.delete();`);
    }
  });
});
