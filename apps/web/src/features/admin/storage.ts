import type { BackupRequest, RetentionUpdate, Snapshot } from "../../shared/api/api-storage";
import { formatNumber } from "../../shared/lib/format";

const GiB = 2 ** 30;

/** Accept either decimal separator. An empty or malformed limit must never disable the quota. */
export function quotaBytes(value: string): number | undefined {
  const input = value.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(input)) return undefined;
  const bytes = Math.round(Number(input.replace(",", ".")) * GiB);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : undefined;
}

/** Use the shortest decimal that preserves the exact byte limit on a round trip. */
export function formatLimit(bytes: number): string {
  for (let digits = 0; digits <= 10; digits++) {
    const decimal = formatNumber(bytes / GiB, { maximumFractionDigits: digits, useGrouping: false });
    if (quotaBytes(decimal) === bytes) return decimal;
  }
  return (bytes / GiB).toFixed(10);
}

export function capacityLevel(used: number, total: number | null) {
  if (!total) return "unlimited";
  const fraction = used / total;
  if (fraction >= 1) return "full";
  if (fraction >= 0.95) return "danger";
  return fraction >= 0.8 ? "warn" : "ok";
}

/** Keep displayed units consistent with the GiB quota editor. */
export function storageSize(bytes: number): string {
  if (bytes < 1024) return formatNumber(bytes) + " B";
  const unit = Math.min(5, Math.floor(Math.log2(bytes) / 10));
  return formatNumber(bytes / 1024 ** unit, { maximumFractionDigits: 2 }) + " " + ["B", "KiB", "MiB", "GiB", "TiB", "PiB"][unit];
}

export function snapshotTime(id: string): number {
  if (!/^\d{8}T\d{6}Z$/.test(id)) return NaN;
  const iso = id.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6.000Z");
  const time = Date.parse(iso);
  return Number.isFinite(time) && new Date(time).toISOString() === iso ? time : NaN;
}

export function backupOverdue(id: string | undefined, now: number): boolean {
  const time = id && snapshotTime(id);
  return !time || now - time > 30 * 3600_000;
}

export function backupRequest(action: BackupRequest["action"], snapshot: string | null, confirm?: string): BackupRequest | null {
  if (action === "snapshot") return snapshot === null ? { action, snapshot } : null;
  if (!snapshot || !Number.isFinite(snapshotTime(snapshot))) return null;
  if (action === "verify") return { action, snapshot };
  return confirm === snapshot ? { action, snapshot, confirm } : null;
}

export function retentionDays(text: string): number | undefined {
  const raw = text.trim();
  if (!/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return n >= 1 && n <= 3650 ? n : undefined;
}

export function retentionRequest(days: number | null | undefined, previousDays: number | null, confirm: boolean): RetentionUpdate | null {
  if (days === undefined || days === previousDays) return null;
  if (days !== null) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) return null;
    if ((previousDays === null || days < previousDays) && !confirm) return null;
  }
  return { days, previousDays, confirm };
}

/** Estimate only visible copies, using the worker's UTC clock rather than the browser's. */
export function retentionPreview(snapshots: Snapshot[], days: number, updatedAt: number) {
  const cutoff = updatedAt - days * 86_400;
  const eligible = [...snapshots].sort((a, b) => b.id.localeCompare(a.id)).slice(3)
    .filter(s => !s.restored && snapshotTime(s.id) < cutoff * 1000).length;
  return { cutoff, eligible };
}

/** Pipe large archives directly to disk. A short body aborts the pending file instead of committing it. */
export async function writePortable(response: Response, expected: number, target: WritableStream<Uint8Array>) {
  if (response.status !== 200 || !response.body || !Number.isSafeInteger(expected) || expected <= 0) {
    await target.abort();
    throw new Error("Unavailable backup");
  }
  let bytes = 0;
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.length;
      if (bytes > expected) throw new Error("Backup too large");
      controller.enqueue(chunk);
    },
    flush() {
      if (bytes !== expected) throw new Error("Incomplete backup");
    },
  });
  await response.body.pipeThrough(counted).pipeTo(target);
}
