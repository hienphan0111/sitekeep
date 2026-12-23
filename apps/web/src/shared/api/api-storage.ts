import { get, post, put } from "./client";

export type StorageProject = { id: string; name: string; versions: number; bytes: number; limitBytes: number | null };
export type Snapshot = { id: string; dbBytes: number; fileBytes: number; verified: boolean; restored: boolean };
export type BackupRequest =
  | { action: "snapshot"; snapshot: null }
  | { action: "verify"; snapshot: string }
  | { action: "restore"; snapshot: string; confirm: string };

export interface BackupRetention { days: number | null; lastRun: number | null; removed: number; failed: boolean }
export interface RetentionUpdate { days: number | null; previousDays: number | null; confirm: boolean }

export interface BackupStatus {
  retention: BackupRetention | null;
  driver: "s3" | "local" | "gcs";
  enabled: boolean;
  updatedAt: number;
  totalBytes: number;
  freeBytes: number;
  stale: boolean;
  offsite: boolean;
  offsiteAt: number | null;
  portable: null | { id: string; bytes: number; sha256: string };
  snapshots: Snapshot[];
  job: {
    id: string;
    action: BackupRequest["action"];
    snapshot: string | null;
    state: "queued" | "running" | "succeeded" | "failed";
    error?: string;
  } | null;
}

export const storageApi = {
  projects: (signal: AbortSignal) => get<{ projects: StorageProject[] }>("/admin/storage/projects", { signal }),
  setQuota: (id: string, limitBytes: number | null) =>
    put<{ ok: true }>("/admin/storage/projects/" + encodeURIComponent(id), { limitBytes }),
  backups: (signal: AbortSignal) => get<BackupStatus>("/admin/storage/backups", { signal }),
  setRetention: (body: RetentionUpdate) =>
    put<{ ok: true; days: number | null }>("/admin/storage/retention", body),
  run: (body: BackupRequest) => post<{ ok: true; id: string }>("/admin/storage/backups", body),
};
export const backupKey = ["admin", "storage", "backups"] as const;
