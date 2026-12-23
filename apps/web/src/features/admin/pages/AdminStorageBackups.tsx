import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { backupKey, storageApi, type BackupStatus, type BackupRequest } from "../../../shared/api/api-storage";
import { formatDate } from "../../../shared/lib/format";
import { RetentionSettings } from "./AdminStorageRetention";
import { Dialog } from "../../../shared/ui/Dialog";
import { backupRequest, snapshotTime, storageSize, writePortable } from "../storage";

const workerErrors = ["snapshot_failed", "verify_failed", "restore_failed", "low_space", "recovery_exists", "interrupted"] as const;

function JobStatus({ job }: { job: NonNullable<BackupStatus["job"]> }) {
  const { t } = useTranslation("admin");
  const reason = workerErrors.find(code => code === job.error) ?? "unknown";
  const style = job.state === "failed" ? "error" : job.state === "succeeded" ? "success" : "notice";
  return (
    <p role="status" className={style}>
      {t(`storage.job.${job.action}`)} {job.snapshot && <code>{job.snapshot}</code>} · {t(`storage.state.${job.state}`)}
      {job.state === "failed" && <> · {t(`storage.errors.${reason}`)}</>}
    </p>
  );
}

export function BackupList({ data, failed }: { data: BackupStatus; failed: boolean }) {
  const { t } = useTranslation(["admin", "common"]);
  const client = useQueryClient();
  const [limit, setLimit] = useState(10);
  const [restore, setRestore] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const occupied = data.snapshots.some(s => s.restored);
  const disabled = sending || failed || data.stale || data.job?.state === "queued" || data.job?.state === "running";
  const confirmed = backupRequest("restore", restore, confirm);

  async function run(request: BackupRequest | null) {
    if (!request || disabled || (request.action === "restore" && occupied)) return;
    setSending(true);
    setError("");
    try {
      const { id } = await storageApi.run(request);
      await client.cancelQueries({ queryKey: backupKey });
      client.setQueryData<BackupStatus>(backupKey, current => current && {
        ...current, job: { id, action: request.action, snapshot: request.snapshot, state: "queued" },
      });
      setRestore(null);
    } catch (e) {
      setError((e as Error).message);
      void client.invalidateQueries({ queryKey: backupKey });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card">
      <div className="row wrap">
        <h2>{t("storage.backups")}</h2>
        <div className="spacer" />
        <button className="primary" disabled={disabled} onClick={() => void run(backupRequest("snapshot", null))}>{t("storage.now")}</button>
      </div>
      {data.job && <JobStatus job={data.job} />}
      {!restore && error && <p role="alert" className="error">{error}</p>}
      {occupied && <p className="notice">{t("storage.occupied")}</p>}
      {!data.snapshots.length ? <p className="muted">{t("storage.noCopies")}</p> : (
        <table className="phone-cards" aria-label={t("storage.backups")}>
          <thead><tr>
            <th>{t("storage.backupTime")}</th><th>{t("storage.db")}</th>
            <th>{t("storage.objects")}</th><th>{t("common:fields.status")}</th><th />
          </tr></thead>
          <tbody>
            {data.snapshots.slice(0, limit).map(s => {
              const time = snapshotTime(s.id);
              return (
                <tr key={s.id}>
                  <td className="pc-title">
                    {Number.isFinite(time) && <div>{formatDate(new Date(time).toISOString())}</div>}
                    <code className="muted">{s.id}</code>
                  </td>
                  <td data-label={t("storage.db")}>{storageSize(s.dbBytes)}</td>
                  <td data-label={t("storage.objects")}>{storageSize(s.fileBytes)}</td>
                  <td data-label={t("common:fields.status")}>
                    <div className="row wrap">
                      <span className={s.verified ? "badge ok" : "badge"}>{t(s.verified ? "storage.verified" : "storage.unchecked")}</span>
                      {s.restored && <span className="badge info">{t("storage.restored")}</span>}
                    </div>
                  </td>
                  <td className="pc-actions">
                    <div className="row wrap">
                      <button disabled={disabled || !Number.isFinite(time)} aria-label={t("storage.verify") + " " + s.id}
                        onClick={() => void run(backupRequest("verify", s.id))}>{t("storage.verify")}</button>
                      <button disabled={disabled || occupied || !Number.isFinite(time)} aria-label={t("storage.restore") + " " + s.id}
                        onClick={() => { setRestore(s.id); setConfirm(""); setError(""); }}>{t("storage.restore")}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {limit < data.snapshots.length && <button onClick={() => setLimit(limit + 20)}>{t("common:actions.showMore")}</button>}
      {restore && <Dialog title={t("storage.restore")} onClose={() => !sending && setRestore(null)}>
        <form onSubmit={e => { e.preventDefault(); void run(confirmed); }}>
          <p>{t("storage.restoreHint")}</p>
          <p><code className="mono-tag">{restore}</code></p>
          <label>{t("storage.typeId")}
            <input value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} disabled={sending} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" disabled={sending} onClick={() => setRestore(null)}>{t("common:actions.cancel")}</button>
            <button className="primary" disabled={!confirmed || disabled || occupied}>{t("storage.restore")}</button>
          </div>
        </form>
      </Dialog>}
    </section>
  );
}

interface SaveWindow {
  showSaveFilePicker?(options: { suggestedName: string }): Promise<FileSystemFileHandle>;
}

export function BackupSettings({ data, unavailable = false, onClose }: { data: BackupStatus; unavailable?: boolean; onClose(): void }) {
  const { t } = useTranslation(["admin", "common"]);
  const [busy, setBusy] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  // Keep the filename and checksum shown when the admin selected the archive, even during polling.
  const [portable] = useState(data.portable);
  const picker = typeof window !== "undefined" && (window as SaveWindow).showSaveFilePicker?.bind(window);
  const name = portable && "nni-" + portable.id + ".tar.age";
  const href = portable && "/api/v1/admin/storage/portable/" + encodeURIComponent(portable.id);

  async function save() {
    if (busy || !picker || !portable || !name || !href) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setSaved("");
    setFailed(false);
    try {
      const handle = await picker({ suggestedName: name });
      const response = await fetch(href, { credentials: "same-origin", redirect: "error", cache: "no-store", signal: controller.signal });
      if (response.status !== 200 || !response.headers.get("content-type")?.startsWith("application/octet-stream")) {
        controller.abort();
        throw new Error("Download failed");
      }
      await writePortable(response, portable.bytes, await handle.createWritable());
      setSaved(portable.id);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setFailed(true);
    } finally {
      active.current = null;
      setBusy(false);
    }
  }

  return (
    <Dialog title={t("storage.settings")} onClose={() => !busy && !savingPolicy && onClose()}>
      <div className="storage-settings">
        {data.retention
          ? <RetentionSettings data={data} policy={data.retention} unavailable={unavailable}
              saving={savingPolicy} setSaving={setSavingPolicy} />
          : <p className="muted">{t("storage.keep.unavailable")}</p>}
        <h3>{t("storage.automatic")}</h3>
        <p>{t("storage.automaticHint")}</p>
        <p>{t("storage.keep.windows")}</p>
        {!!data.offsiteAt && <p className="small muted">{t("storage.receipt", { time: formatDate(new Date(data.offsiteAt * 1000).toISOString()) })}</p>}
        <h3>{t("storage.manual")}</h3>
        {portable && href && name ? (
          <>
            <p>{t("storage.manualHint")}</p>
            {data.snapshots[0] && data.snapshots[0].id > portable.id && <p className="notice">{t("storage.older")}</p>}
            <p><code>{name}</code> · {storageSize(portable.bytes)}</p>
            <p className="storage-hash small">SHA-256 <code>{portable.sha256}</code></p>
            {!picker && <p className="muted small">{t("storage.downloadHint")}</p>}
          </>
        ) : <p className="muted">{t("storage.unavailable")}</p>}
        {failed && <p role="alert" className="error">{t("storage.failedCopy")}</p>}
        {saved && <p role="status" className="success">{t("storage.savedCopy", { id: saved })}</p>}
      </div>
      <div className="dialog-actions">
        <button disabled={savingPolicy} onClick={() => busy ? active.current?.abort() : onClose()}>{t(busy ? "common:actions.cancel" : "common:actions.close")}</button>
        {href && name && (picker
          ? <button className="primary" disabled={busy || savingPolicy} onClick={() => void save()}>{t(busy ? "storage.writing" : "storage.saveAs")}</button>
          : <a className="strong-link" href={href} download={name}>{t("storage.download")}</a>)}
      </div>
    </Dialog>
  );
}
