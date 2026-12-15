/**
 * Proje Ayarları → İş Tipleri → Resmi yazı antedi (docs/features/CORRESPONDENCE.md "Letterhead"): two
 * logos, a title and footer lines printed on every page of the project's outgoing letters.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LETTERHEAD_FOOTER_MAX_LINES, LETTERHEAD_LOGO_MAX_BYTES, LETTERHEAD_TITLE_MAX, type ProjectLetterhead } from "@sitekeep/shared";
import { worksApi } from "../../../shared/api/api-works";
import { useLoad, useProject } from "../../../app/context/project";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";

/** Longest side of a logo after conversion (pixels): sharp at print size, small enough to store. */
const LOGO_MAX_PX = 1600;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/**
 * A logo file as a PNG / JPEG data URL. PNG and JPEG are kept when small enough; SVG, WebP and large
 * images are drawn on a canvas (SVG at a high resolution) and stored as PNG.
 */
async function logoDataUrl(file: File): Promise<string> {
  const direct = file.type === "image/png" || file.type === "image/jpeg";
  if (direct && file.size <= LETTERHEAD_LOGO_MAX_BYTES) return readAsDataUrl(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 400;
    const h0 = img.naturalHeight || 140;
    const scale = Math.min(LOGO_MAX_PX / Math.max(w0, h0), file.type === "image/svg+xml" ? 16 : 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LetterheadSettings() {
  const { t } = useTranslation(["projectSettings", "common"]);
  const project = useProject();
  const { data, reload } = useLoad(() => worksApi.letterhead(project.id), [project.id]);
  const [form, setForm] = useState<ProjectLetterhead | null>(null);
  const [footer, setFooter] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setForm(data);
      setFooter(data.footerLines.join("\n"));
    }
  }, [data]);

  if (!form) return <LoadingIndicator />;
  const canEdit = project.isProjectAdmin;

  async function pick(side: "logoLeft" | "logoRight", file: File | undefined) {
    if (!file || !form) return;
    setMsg(null);
    try {
      setForm({ ...form, [side]: await logoDataUrl(file) });
    } catch {
      setMsg({ ok: false, text: t("letterhead.logoUnreadable") });
    }
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setMsg(null);
    try {
      const saved = await worksApi.setLetterhead(project.id, {
        ...form,
        footerLines: footer.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, LETTERHEAD_FOOTER_MAX_LINES),
      });
      setForm(saved);
      setFooter(saved.footerLines.join("\n"));
      setMsg({ ok: true, text: t("letterhead.saved") });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const logo = (side: "logoLeft" | "logoRight") => (
    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
      <label htmlFor={`letterhead-${side}`}>{t(`letterhead.${side}`)}</label>
      <div className="letterhead-logo">
        {form[side] ? <img src={form[side]!} alt={t(`letterhead.${side}`)} /> : <span className="muted small">{t("letterhead.noLogo")}</span>}
      </div>
      {canEdit && (
        <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
          <input
            id={`letterhead-${side}`}
            type="file"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            onChange={(e) => {
              void pick(side, e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {form[side] && (
            <button type="button" className="small" onClick={() => setForm({ ...form, [side]: null })}>
              {t("common:actions.remove")}
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="card" data-testid="letterhead-settings">
      <h2 style={{ marginTop: 0 }}>{t("letterhead.heading")}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t("letterhead.description")}
      </p>
      <label className="check">
        <input type="checkbox" checked={form.enabled} disabled={!canEdit} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> {t("letterhead.enabled")}
      </label>
      <div className="row wrap" style={{ gap: 16, alignItems: "flex-start", marginTop: 8 }}>
        {logo("logoLeft")}
        {logo("logoRight")}
      </div>
      <div className="muted small">{t("letterhead.logoHelp")}</div>
      <label htmlFor="letterhead-title">{t("letterhead.title")}</label>
      <input
        id="letterhead-title"
        value={form.title}
        maxLength={LETTERHEAD_TITLE_MAX}
        disabled={!canEdit}
        onChange={(e) => setForm({ ...form, title: e.target.value })}
        style={{ width: "100%", boxSizing: "border-box" }}
      />
      <label htmlFor="letterhead-footer">{t("letterhead.footer")}</label>
      <textarea
        id="letterhead-footer"
        rows={3}
        value={footer}
        disabled={!canEdit}
        onChange={(e) => setFooter(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box" }}
      />
      <div className="muted small">{t("letterhead.footerHelp", { max: LETTERHEAD_FOOTER_MAX_LINES })}</div>
      {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
      {canEdit && (
        <div className="dialog-actions">
          <a className="btn" href={`/api/v1/projects/${project.id}/letterhead/preview.pdf`} target="_blank" rel="noreferrer">
            {t("letterhead.preview")}
          </a>
          <button className="primary" disabled={busy} onClick={() => void save()}>
            {t("common:actions.save")}
          </button>
        </div>
      )}
    </div>
  );
}
