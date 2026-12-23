import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/client";
import { backupKey, storageApi, type BackupStatus, type BackupRetention } from "../../../shared/api/api-storage";
import { formatDate, formatNumber } from "../../../shared/lib/format";
import { retentionDays, retentionPreview, retentionRequest } from "../storage";

type Draft = { previousDays: number | null; enabled: boolean; input: string; confirmed: boolean };

function date(seconds: number) {
  return formatDate(new Date(seconds * 1000).toISOString());
}

export function RetentionSettings({ data, policy, unavailable, saving, setSaving }: {
  data: BackupStatus;
  policy: BackupRetention;
  unavailable: boolean;
  saving: boolean;
  setSaving(value: boolean): void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ days: number | null } | null>(null);
  const edit = draft ?? { previousDays: policy.days, enabled: policy.days !== null, input: String(policy.days ?? ""), confirmed: false };
  const stale = data.stale || !data.updatedAt || unavailable;
  const changed = edit.previousDays !== policy.days;
  const disabled = stale || saving || changed;
  const days = edit.enabled ? retentionDays(edit.input) : null;
  const needsConfirmation = days != null && (policy.days === null || days < policy.days);
  const request = retentionRequest(days, edit.previousDays, edit.confirmed);
  const preview = days && !stale && !changed ? retentionPreview(data.snapshots, days, data.updatedAt) : null;

  function change(next: Partial<Draft> | null) {
    setSaved(null);
    setError("");
    // Consent applies only to the precise policy the administrator reviewed.
    setDraft(next && { ...edit, confirmed: false, ...next });
  }

  async function save() {
    if (disabled || !request) return;
    setSaving(true);
    setError("");
    try {
      const result = await storageApi.setRetention(request);
      await client.cancelQueries({ queryKey: backupKey });
      client.setQueryData<BackupStatus>(backupKey, old => old?.retention
        ? { ...old, retention: { ...old.retention, days: result.days } } : old);
      setDraft(null);
      setSaved(result);
    } catch (e) {
      const conflict = e instanceof ApiError && e.status === 409;
      if (conflict) setDraft(null);
      setError(conflict ? t("storage.keep.changed") : (e as Error).message);
    } finally {
      void client.invalidateQueries({ queryKey: backupKey });
      setSaving(false);
    }
  }

  return (
    <form className="storage-retention" onSubmit={e => { e.preventDefault(); void save(); }}>
      <div className="row wrap">
        <h3>{t("storage.keep.title")}</h3>
        <span className="badge info">{policy.days === null
          ? t("storage.keep.all") : t("storage.keep.current", { days: formatNumber(policy.days) })}</span>
      </div>
      <p>{t("storage.keep.hint")}</p>
      {policy.lastRun != null && <p className="muted small">{t("storage.keep.last", {
        time: date(policy.lastRun), removed: formatNumber(policy.removed),
      })}</p>}
      {policy.failed && <p role="alert" className="error">{t("storage.keep.failed")}</p>}
      {stale && <p role="alert" className="notice">{t("storage.stale")}</p>}
      {changed && <div role="alert" className="row wrap notice">
        {t("storage.keep.changed")}
        <button type="button" disabled={saving} onClick={() => change(null)}>{t("common:actions.refresh")}</button>
      </div>}
      <div className="storage-retention-fields row wrap">
        <label className="row">
          <input type="checkbox" checked={edit.enabled} disabled={disabled}
            onChange={e => change({ enabled: e.target.checked })} />
          {t("storage.keep.enable")}
        </label>
        {edit.enabled && <label className="row">
          {t("storage.keep.days")}
          <input inputMode="numeric" value={edit.input} disabled={disabled}
            aria-invalid={days === undefined && !!edit.input} onChange={e => change({ input: e.target.value })} />
        </label>}
      </div>
      {days === undefined && <p className="notice">{t("storage.keep.invalid")}</p>}
      {preview && <p className="small" aria-live="polite">{t("storage.keep.preview", {
        total: formatNumber(data.snapshots.length), affected: formatNumber(preview.eligible), time: date(preview.cutoff),
      })}</p>}
      {!edit.enabled && policy.days !== null && <p className="small">{t("storage.keep.disable")}</p>}
      {needsConfirmation && !disabled && <label className="row notice">
        <input type="checkbox" checked={edit.confirmed} onChange={e => change({ confirmed: e.target.checked })} />
        {t("storage.keep.confirm", { days: formatNumber(days) })}
      </label>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row wrap">
        <button type="submit" className="primary" disabled={disabled || !request}>
          {t(saving ? "common:status.saving" : "storage.keep.save")}
        </button>
        {saved?.days === policy.days && !draft && <span className="muted small" role="status">{t("messages.saved")}</span>}
      </div>
    </form>
  );
}
