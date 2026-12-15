/**
 * How much model conversion may run at once (docs/server/jobs.md#model-conversions). The server is
 * shared with web requests (and on the live VM with another application), and the app container
 * has no memory limit, so the defaults are conservative and every step up is checked against the
 * memory available at that moment:
 *
 * - CDE_CONVERSION_CONCURRENCY (default 1): model conversions (ifc_to_frag) at once. A second one only
 *   starts while MemAvailable ≥ CDE_CONVERSION_MIN_FREE_MB (default 6144) + what that conversion needs
 *   (the Revit converter's memory cap for a model a module converts, else the estimate for its IFC).
 * - CDE_CONVERSION_PARALLEL (default on, "0" = off): within one conversion the element index and the
 *   viewer file in two threads, while MemAvailable ≥ CDE_CONVERSION_PARALLEL_FREE_MB (default 4096) +
 *   the second thread's estimate. Otherwise one thread does both in turn, as before.
 * - At most (cores − 2) conversion threads in all, so two cores stay free for web requests
 *   (at least one thread, so a 2-core server still converts).
 * - CDE_CONVERSION_NICE (default 10): Linux nice value of the conversion threads.
 */
import { readFile } from "node:fs/promises";
import os from "node:os";

export interface ConversionLimits {
  concurrency: number;
  parallel: boolean;
  minFreeMb: number;
  parallelFreeMb: number;
  /** Conversion threads at most, over all running conversions. */
  threads: number;
  nice: number;
}

function intEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

export function conversionLimits(env: NodeJS.ProcessEnv = process.env, cpus = os.availableParallelism?.() ?? os.cpus().length): ConversionLimits {
  return {
    concurrency: intEnv(env, "CDE_CONVERSION_CONCURRENCY", 1, 1, 4),
    parallel: env.CDE_CONVERSION_PARALLEL?.trim() !== "0",
    minFreeMb: intEnv(env, "CDE_CONVERSION_MIN_FREE_MB", 6144, 0, 1 << 20),
    parallelFreeMb: intEnv(env, "CDE_CONVERSION_PARALLEL_FREE_MB", 4096, 0, 1 << 20),
    threads: Math.max(1, cpus - 2),
    nice: intEnv(env, "CDE_CONVERSION_NICE", 10, 0, 19),
  };
}

/** Memory the system can still give out (Linux MemAvailable, which counts reclaimable cache), in MB. */
export async function availableMemoryMb(): Promise<number> {
  try {
    const m = /^MemAvailable:\s+(\d+)\s+kB/m.exec(await readFile("/proc/meminfo", "utf8"));
    if (m) return Math.floor(Number(m[1]) / 1024);
  } catch {
    /* not Linux */
  }
  return Math.floor(os.freemem() / (1024 * 1024));
}

/**
 * Memory of one conversion for an IFC of `bytes` (web-ifc holds the parsed model). Measured on a
 * 391 MB IFC: 2.5–3.1 GB peak for index + viewer file in one thread, 2.9–3.6 GB in two. Rounded up.
 */
export function threadEstimateMb(bytes: number): number {
  return Math.ceil(512 + (7 * bytes) / (1024 * 1024));
}

/**
 * The Revit converter's memory cap (Connect, server/model/rvt.ts memoryLimitMb): SITEKEEP_RVT_MEMORY_MB,
 * else a quarter of the server's memory between 2048 and 4096 MB. 0 (no cap) counts as 4096.
 */
export function moduleConverterCapMb(env: NodeJS.ProcessEnv = process.env, totalMb = os.totalmem() / (1024 * 1024)): number {
  const raw = env.SITEKEEP_RVT_MEMORY_MB?.trim();
  const n = raw ? Number(raw) : NaN;
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  if (Number.isFinite(n) && n === 0) return 4096;
  return Math.min(4096, Math.max(2048, Math.floor(totalMb / 4)));
}
