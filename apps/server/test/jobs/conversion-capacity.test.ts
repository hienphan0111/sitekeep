// Model conversions at once (jobs/conversion-capacity.ts): one by default; a second only when enabled,
// with a free conversion thread and enough available memory; never two of the same version.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { jobs } from "../../src/db/schema.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { JobQueue, type JobQueueOptions } from "../../src/jobs/queue.js";
import { conversionLimits, moduleConverterCapMb, threadEstimateMb } from "../../src/jobs/conversion-capacity.js";

let dataDir: string;
let handle: DbHandle;
let storage: LocalStorage;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "sk-conv-cap-"));
  handle = await openDb("memory://");
  storage = new LocalStorage(path.join(dataDir, "storage"));
});
afterAll(async () => {
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await handle.db.delete(jobs);
});

describe("conversion limits", () => {
  it("defaults to one conversion, index and viewer file in parallel, two cores kept free", () => {
    expect(conversionLimits({}, 4)).toEqual({ concurrency: 1, parallel: true, minFreeMb: 6144, parallelFreeMb: 4096, threads: 2, nice: 10 });
    expect(conversionLimits({}, 2).threads).toBe(1);
    const env = { CDE_CONVERSION_CONCURRENCY: "2", CDE_CONVERSION_PARALLEL: "0", CDE_CONVERSION_MIN_FREE_MB: "8000", CDE_CONVERSION_NICE: "5" };
    expect(conversionLimits(env, 8)).toMatchObject({ concurrency: 2, parallel: false, minFreeMb: 8000, threads: 6, nice: 5 });
    expect(conversionLimits({ CDE_CONVERSION_CONCURRENCY: "x" }, 4).concurrency).toBe(1);
  });

  it("follows the Revit converter's memory cap", () => {
    expect(moduleConverterCapMb({}, 16_000)).toBe(4000);
    expect(moduleConverterCapMb({}, 64_000)).toBe(4096);
    expect(moduleConverterCapMb({ SITEKEEP_RVT_MEMORY_MB: "6000" }, 16_000)).toBe(6000);
    expect(threadEstimateMb(391 * 1024 * 1024)).toBeGreaterThan(2000);
  });
});

describe("conversions in the queue", () => {
  async function run(opts: JobQueueOptions, versions: string[]) {
    const queue = new JobQueue(handle.db, storage, { pollMs: 10, ...opts });
    let active = 0;
    let most = 0;
    const byVersion = new Map<string, number>();
    let sameVersionAtOnce = false;
    queue.register("ifc_to_frag", async (job) => {
      const v = String(job.payload.versionId);
      active++;
      byVersion.set(v, (byVersion.get(v) ?? 0) + 1);
      if (byVersion.get(v)! > 1) sameVersionAtOnce = true;
      most = Math.max(most, active);
      await new Promise((r) => setTimeout(r, 60));
      byVersion.set(v, byVersion.get(v)! - 1);
      active--;
    });
    for (const v of versions) await queue.enqueue("ifc_to_frag", { versionId: v });
    await queue.start();
    try {
      await vi.waitFor(async () => expect((await handle.db.select().from(jobs)).every((j) => j.status === "done")).toBe(true), { timeout: 5000 });
    } finally {
      queue.stop();
    }
    return { most, sameVersionAtOnce };
  }
  const versions = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
  const plenty = async () => 30_000;

  it("runs one at a time by default", async () => {
    expect((await run({ availableMemoryMb: plenty, conversion: { threads: 6 } }, versions)).most).toBe(1);
  });

  it("runs two at once when enabled, with memory and a thread to spare", async () => {
    expect((await run({ availableMemoryMb: plenty, conversion: { concurrency: 2, threads: 6 } }, versions)).most).toBe(2);
  });

  it("keeps to one when the memory is short or no thread is free", async () => {
    expect((await run({ availableMemoryMb: async () => 6000, conversion: { concurrency: 2, threads: 6 } }, versions)).most).toBe(1);
    expect((await run({ availableMemoryMb: plenty, conversion: { concurrency: 2, threads: 1 } }, versions)).most).toBe(1);
  });

  it("never converts the same version twice at once", async () => {
    const same = [versions[0]!, versions[0]!, versions[1]!];
    const r = await run({ availableMemoryMb: plenty, conversion: { concurrency: 3, threads: 6 } }, same);
    expect(r.sameVersionAtOnce).toBe(false);
    expect(r.most).toBe(2);
  });
});

describe("index and viewer file in two threads", () => {
  type Second = { takeSecondThread(jobId: string, bytes: number): Promise<boolean> };
  const big = 391 * 1024 * 1024;
  it("only with the setting, a free thread and the memory for it", async () => {
    const q = (mem: number, conversion: Partial<ReturnType<typeof conversionLimits>>) =>
      new JobQueue(handle.db, storage, { availableMemoryMb: async () => mem, conversion }) as unknown as Second;
    expect(await q(8_000, { threads: 2, parallel: true }).takeSecondThread("j", big)).toBe(true);
    // 4096 MB headroom + ~3.2 GB for the second thread.
    expect(await q(6_000, { threads: 2, parallel: true }).takeSecondThread("j", big)).toBe(false);
    expect(await q(12_000, { threads: 1, parallel: true }).takeSecondThread("j", big)).toBe(false);
    expect(await q(12_000, { threads: 2, parallel: false }).takeSecondThread("j", big)).toBe(false);
  });
});
