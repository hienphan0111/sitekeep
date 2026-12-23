import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { backupKey, storageApi, type BackupStatus, type StorageProject } from "../../../shared/api/api-storage";
import { formatDate, formatNumber, formatPercent } from "../../../shared/lib/format";
import { Dialog } from "../../../shared/ui/Dialog";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { backupOverdue, capacityLevel, formatLimit, quotaBytes, snapshotTime, storageSize } from "../storage";
import { BackupList, BackupSettings } from "./AdminStorageBackups";
import "./admin-storage.css";

export function AdminStorageSection() {
  const { t } = useTranslation(["admin", "common"]);
  const [settings, setSettings] = useState(false);
  const projects = useQuery({
    queryKey: ["admin", "storage", "projects"],
    queryFn: ({ signal }) => storageApi.projects(signal),
    refetchInterval: 60_000,
  });
  const backups = useQuery({
    queryKey: backupKey,
    queryFn: ({ signal }) => storageApi.backups(signal),
    refetchInterval: ({ state }) => {
      const job = state.data?.job;
      return job?.state === "queued" || job?.state === "running" ? 3000 : 30_000;
    },
  });
  const data = backups.data;
  const list = projects.data?.projects;
  return (
    <div className="stack admin-storage">
      <section className="card">
        <div className="row wrap">
          <h2>{t("storage.title")}</h2>
          {data && <span className="badge info">{t(`storage.driver.${data.driver}`)}</span>}
          <div className="spacer" />
          <button onClick={() => { void projects.refetch(); void backups.refetch(); }}>{t("common:actions.refresh")}</button>
          {data?.enabled && <button onClick={() => setSettings(true)}>{t("storage.settings")}</button>}
        </div>
        {backups.error && <p className="error" role="alert">{backups.error.message}</p>}
        {projects.error && <p className="error" role="alert">{projects.error.message}</p>}
        {(projects.isPending || backups.isPending) && <LoadingIndicator compact />}
        <div className="storage-summary">
          {list && (
            <div>
              <div>{t("storage.files")}</div>
              <strong>{storageSize(list.reduce((sum, p) => sum + p.bytes, 0))}</strong>
              <div className="muted small">{t("storage.fileStats", {
                projects: formatNumber(list.length), versions: formatNumber(list.reduce((sum, p) => sum + p.versions, 0)),
              })}</div>
            </div>
          )}
          {data?.enabled && <DiskSummary data={data} />}
        </div>
        {data && !data.enabled && <p className="muted">{t("storage.disabled")}</p>}
        {data?.enabled && <BackupHealth data={data} />}
      </section>
      {list && <ProjectQuotas projects={list} onRefresh={() => void projects.refetch()} />}
      {data?.enabled && <BackupList data={data} failed={backups.isError} />}
      {settings && data?.enabled && <BackupSettings data={data} unavailable={backups.isError} onClose={() => setSettings(false)} />}
    </div>
  );
}

function DiskSummary({ data }: { data: BackupStatus }) {
  const { t } = useTranslation("admin");
  const latest = data.snapshots[0];
  const time = latest && snapshotTime(latest.id);
  const used = data.totalBytes - data.freeBytes;
  return (
    <>
      {!!data.totalBytes && (
        <div>
          <div>{t("storage.backupDisk")}</div>
          <strong>{formatPercent(used / data.totalBytes, 1)}</strong>
          <div className="muted small">{t("storage.remaining", { free: storageSize(data.freeBytes), total: storageSize(data.totalBytes) })}</div>
          <UsageBar used={used} limit={data.totalBytes} />
        </div>
      )}
      <div>
        <div>{t("storage.copies")}</div>
        <strong>{formatNumber(data.snapshots.length)} · {storageSize(data.snapshots.reduce((sum, s) => sum + s.dbBytes + s.fileBytes, 0))}</strong>
        {!!time && <div className="muted small">{t("storage.copyStats", { time: formatDate(new Date(time).toISOString()) })}</div>}
      </div>
    </>
  );
}

function BackupHealth({ data }: { data: BackupStatus }) {
  const { t } = useTranslation("admin");
  const level = capacityLevel(data.totalBytes - data.freeBytes, data.totalBytes);
  const overdue = backupOverdue(data.snapshots[0]?.id, Date.now());
  return (
    <div className="storage-alerts">
      {data.stale && <p role="alert" className="error">{t("storage.stale")}</p>}
      {level !== "ok" && level !== "unlimited" && (
        <p role="alert" className={level === "warn" ? "notice" : "error"}>{t("storage.lowDisk")}</p>
      )}
      {overdue && <p role="alert" className="notice">{t(data.snapshots.length ? "storage.overdue" : "storage.noCopies")}</p>}
      <div className="row wrap small">
        <span className={data.offsite ? "badge ok" : "notice"}>{t(data.offsite ? "storage.offsiteOk" : "storage.offsiteMissing")}</span>
        <div className="spacer" />
        {!!data.updatedAt && <span className="muted">{t("storage.updated", { time: formatDate(new Date(data.updatedAt * 1000).toISOString()) })}</span>}
      </div>
    </div>
  );
}

function UsageBar({ used, limit }: { used: number; limit: number }) {
  return (
    <div className="storage-bar" aria-hidden="true">
      <span data-level={capacityLevel(used, limit)} style={{ width: Math.min(100, 100 * used / limit) + "%" }} />
    </div>
  );
}

function ProjectQuotas({ projects, onRefresh }: { projects: StorageProject[]; onRefresh(): void }) {
  const { t } = useTranslation(["admin", "common"]);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<StorageProject | null>(null);
  const [saved, setSaved] = useState("");
  const ratio = (p: StorageProject) => p.limitBytes ? p.bytes / p.limitBytes : 0;
  const matches = projects.filter(p => p.name.toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => ratio(b) - ratio(a) || b.bytes - a.bytes);
  return (
    <section className="card">
      <div className="row wrap">
        <h2>{t("storage.projectTitle")}</h2>
        <div className="spacer" />
        {(projects.length > 10 || filter) && <input className="search-input" type="search" value={filter}
          placeholder={t("storage.filter")} aria-label={t("storage.filter")} onChange={e => setFilter(e.target.value)} />}
      </div>
      <p className="muted small">{t("storage.projectHint")}</p>
      {saved && <p className="success" role="status">{t("storage.quotaSaved", { name: saved })}</p>}
      {!matches.length ? <p>{t(projects.length ? "storage.noMatches" : "storage.noProjects")}</p> : (
        <table className="phone-cards" aria-label={t("storage.projectTitle")}>
          <thead>
            <tr>
              <th>{t("common:fields.project")}</th><th>{t("storage.versions")}</th>
              <th>{t("storage.used")}</th><th>{t("storage.quota")}</th><th />
            </tr>
          </thead>
          <tbody>
            {matches.map(p => {
              const level = capacityLevel(p.bytes, p.limitBytes);
              return (
                <tr key={p.id}>
                  <td className="pc-title">{p.name}</td>
                  <td data-label={t("storage.versions")}>{formatNumber(p.versions)}</td>
                  <td data-label={t("storage.used")}>{storageSize(p.bytes)}</td>
                  <td data-label={t("storage.quota")}>
                    {!p.limitBytes ? <span className="muted">{t("storage.unlimited")}</span> : (
                      <>
                        <div className="row wrap">
                          {storageSize(p.limitBytes)} · {formatPercent(ratio(p), 1)}
                          {level !== "ok" && <span className={level === "warn" ? "badge warn" : "badge danger"}>{t(`storage.${level}`)}</span>}
                        </div>
                        <UsageBar used={p.bytes} limit={p.limitBytes} />
                      </>
                    )}
                  </td>
                  <td className="pc-actions">
                    <button aria-label={t("storage.editQuota") + " · " + p.name} onClick={() => { setSaved(""); setEditing(p); }}>
                      {t("storage.editQuota")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {editing && <QuotaDialog project={editing} onClose={() => setEditing(null)}
        onSaved={() => { setSaved(editing.name); setEditing(null); onRefresh(); }} />}
    </section>
  );
}

function QuotaDialog({ project, onClose, onSaved }: { project: StorageProject; onClose(): void; onSaved(): void }) {
  const { t } = useTranslation(["admin", "common"]);
  const [unlimited, setUnlimited] = useState(project.limitBytes === null);
  const [value, setValue] = useState(project.limitBytes === null ? "" :
    formatLimit(project.limitBytes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bytes = unlimited ? null : quotaBytes(value);
  async function save() {
    if (busy || bytes === undefined || bytes === project.limitBytes) return;
    setBusy(true);
    try {
      await storageApi.setQuota(project.id, bytes);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title={t("storage.editQuota")} onClose={() => !busy && onClose()}>
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <p className="storage-project-name"><strong>{project.name}</strong> · {t("storage.used")} {storageSize(project.bytes)}</p>
        <label className="row">
          <input type="checkbox" checked={unlimited} disabled={busy} onChange={e => setUnlimited(e.target.checked)} />
          {t("storage.unlimited")}
        </label>
        <label>{t("storage.quotaLabel")}
          <input inputMode="decimal" value={value} disabled={busy || unlimited} onChange={e => setValue(e.target.value)}
            aria-invalid={bytes === undefined && !!value} />
        </label>
        {bytes === undefined && !!value && <p className="error" role="alert">{t("storage.invalidLimit")}</p>}
        {!!bytes && bytes <= project.bytes && <p className="notice">{t("storage.blocked")}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={onClose}>{t("common:actions.cancel")}</button>
          <button className="primary" disabled={busy || bytes === undefined || bytes === project.limitBytes}>
            {t(busy ? "common:status.saving" : "common:actions.save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
