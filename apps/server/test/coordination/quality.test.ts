import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { runWorker } from "../../src/coordination/service.js";
import { wasmDir } from "../../src/jobs/queue.js";
import type { QualityRules, QualityResult } from "@sitekeep/shared";

const dir = mkdtempSync(join(tmpdir(), "quality-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const arch = readFileSync(new URL("../fixtures/coord-arch.ifc", import.meta.url), "utf8");
const rules: QualityRules = {
  requirements: ["IFCWALL:Pset_WallCommon.FireRating", "IFCWALL:Pset_WallCommon.IsExternal"],
  classification: true, grids: ["A"], elevations: [0], origin: [0,0,0], angle: 0,
  toleranceMm: 5, minimum: 0,
};
async function scan(text: string, custom = rules) {
  const path = join(dir, "test.ifc");
  writeFileSync(path, text);
  return runWorker<QualityResult>("quality-worker", { path, wasmDir: wasmDir(), rules: custom }, 20000, "timed out");
}
it("checks scoped LOI fields, accepts boolean false, and distinguishes missing grids from a valid local frame", async () => {
  const r = await scan(arch);
  expect(r.elements).toBe(3);
  expect(r.checks.property).toEqual({ total:4, failed:1 });
  expect(r.checks.classification.failed).toBe(3);
  expect(r.checks.grid.failed).toBeGreaterThan(0);
  expect(r.checks.frame.failed).toBe(0);
  expect(r.checks.level.failed).toBe(0);
  expect(r.issues.find(x=>x.code==="property")).toMatchObject({ expressId:117, detail:"Pset_WallCommon.FireRating" });
});
it("flags repeated identifiers, equal representation and placement, level mismatch and rotation", async () => {
  const duplicate = arch.replace("#117=IFCWALL('3vB2YO$MX4xv5uCqZZG0A2'", "#117=IFCWALL('3vB2YO$MX4xv5uCqZZG0A1'").replace("#116,#113", "#106,#103");
  const r = await scan(duplicate, { ...rules, angle: 90, elevations:[1], origin:[1,0,0] });
  expect(r.checks.identity.failed).toBe(1);
  expect(r.checks.duplicate.failed).toBe(1);
  expect(r.checks.level.failed).toBeGreaterThan(0);
  expect(r.checks.frame.failed).toBeGreaterThan(0);
});
it("converts millimetres, reads grid tags and classification relations", async () => {
  const input = arch.replace(".LENGTHUNIT.,$", ".LENGTHUNIT.,.MILLI.").replace(".ELEMENT.,0.);",".ELEMENT.,3000.);")
    .replace("#140=", `#160=IFCGRIDAXIS('A',#11,.T.);
#161=IFCGRIDAXIS('1',#12,.T.);
#162=IFCGRID('3vB2YO$MX4xv5uCqZZG0A9',#5,'Grid',$,$,#44,$,(#160),(#161),$,.RECTANGULAR.);
#163=IFCCLASSIFICATIONREFERENCE($,'Ss_25','Wall',$,$,$);
#164=IFCRELASSOCIATESCLASSIFICATION('3vB2YO$MX4xv5uCqZZG0B1',#5,$,$,(#107),#163);
#140=`);
  const r = await scan(input, { ...rules, elevations: [3.004] });
  expect(r.checks.level.failed).toBe(0);
  expect(r.checks.grid.failed).toBe(0);
  expect(r.checks.classification.failed).toBe(2);
});

it("uses type properties for occurrences without an override and rejects empty IFC data", async () => {
  const typed = arch.replace("#140=", `#160=IFCWALLTYPE('3vB2YO$MX4xv5uCqZZG0A9',#5,'Type',$,$,(#132),$,$,$,.STANDARD.);
#161=IFCRELDEFINESBYTYPE('3vB2YO$MX4xv5uCqZZG0B1',#5,$,$,(#117),#160);
#140=`);
  const r = await scan(typed);
  expect(r.checks.property).toEqual({ total:4, failed:0 });
  await expect(scan(arch.replaceAll("IFCWALL(","IFCGROUP(").replace("IFCSLAB(","IFCGROUP("))).rejects.toThrow();
});

it("never reports missing unique IDs, incomplete reports or lost duplicate peers as fixes", async () => {
  const { compareQuality } = await import("../../src/coordination/quality-followup.js");
  const a = { key:"a", code:"property" as const, locatable:true, kind:"IFCWALL", expressId:1, guid:"a", detail:"Pset.A" };
  const b = { ...a, key:"b", guid:"b" };
  const previous = {version:1, findings:[a,b], count:2};
  const ids = new Map([["a","IFCWALL"]]);
  const r = compareQuality(previous,[],0,ids);
  expect(r.fixed).toEqual([a]);
  expect(r.uncertain).toEqual([b]);
  expect(compareQuality(previous,[],501,ids).fixed).toEqual([]);
  expect(compareQuality(previous,[],0,new Map([["a","IFCSLAB"]])).fixed).toEqual([]);
  const duplicate = {...a, code:"duplicate" as const, peer:"b"};
  expect(compareQuality({ ...previous,count:1,findings:[duplicate] },[],0,ids).fixed).toEqual([]);
});
