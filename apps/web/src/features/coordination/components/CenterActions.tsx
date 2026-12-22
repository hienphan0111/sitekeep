import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { IfcDecision, IfcScanReport } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { formatDate } from "../../../shared/api/api";
import { get, post } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";

type Provider = "codex" | "claude";
type Providers = Record<Provider, "ready" | "missing" | "login" | "blocked">;
type Answer = {
  state: "preview" | "answered" | "failed" | "noMatch" | "blocked" | "noEvidence";
  answer?: string;
  preview?: { question: string; evidence: {ref: number; snippet: string}[] };
  confirmation?: string;
};

export function Analysis({ path }: { path: string }) {
  const { t } = useTranslation("works", { keyPrefix: "nni" });
  const { t: scan } = useTranslation("coordination");
  const { id } = useProject();
  const providers = useLoad(() => get<Providers>("/projects/" + id + "/document-assistant/providers"), [id]);
  const [choice, setChoice] = useState<Provider>();
  const provider = choice ?? (providers.data?.codex !== "ready" && providers.data?.claude === "ready" ? "claude" : "codex");
  const status = providers.data?.[provider];
  const [result, setResult] = useState<Answer>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function request(confirmation?: string) {
    setBusy(true);
    setResult(undefined);
    setError("");
    try { setResult(await post<Answer>(path + "/analyze", { provider, confirmation })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <section aria-live="polite">
    <strong>{scan("scan.analysis")}</strong>
    <p>{scan("scan.aiNotice")}</p>
    <div className="row wrap">
      <select aria-label={t("provider")} value={provider} disabled={busy}
        onChange={e => { setChoice(e.target.value as Provider); setResult(undefined); setError(""); }}>
        <option value="codex">{t("codex")}</option><option value="claude">{t("claude")}</option>
      </select>
      {!result?.preview && <button disabled={status !== "ready" || busy} onClick={() => void request()}>
        {t(busy ? "waiting" : "previewButton")}
      </button>}
    </div>
    <p className="muted small">{status === "login" ? t(provider === "codex" ? "codexLogin" : "claudeLogin")
      : status ? t(status) : providers.error || "…"}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {result?.preview && result.confirmation && <>
      <strong>{t("previewTitle", { provider: t(provider) })}</strong>
      <p>{result.preview.question}</p>
      {result.preview.evidence.map(e => <p className="small" key={e.ref}>[{e.ref}] {e.snippet}</p>)}
      <div className="row wrap">
        <button className="primary" onClick={() => void request(result.confirmation)}>{t("confirmCli", { provider: t(provider) })}</button>
        <button onClick={() => setResult(undefined)}>{t("cancelCli")}</button>
      </div>
    </>}
    {result?.state === "failed" && <p className="error">{t("cliFailed")}</p>}
    {(result?.state === "blocked" || result?.state === "noEvidence" || result?.state === "noMatch") && <p>{t(result.state)}</p>}
    {result?.answer && <p style={{ whiteSpace: "pre-wrap" }}>{result.answer}</p>}
  </section>;
}

export function PairReview({ report, index, onClose, onSaved }: {
  report: IfcScanReport; index: number; onClose(): void; onSaved(): void;
}) {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const path = `/projects/${project.id}/ifc-scans/${report.id}/pairs/${index}`;
  const pair = report.pairs[index]!;
  const history = report.decisions.filter(d => d.pairIndex === index);
  const last = history.at(-1);
  const [status, setStatus] = useState<IfcDecision["status"]>(last?.status ?? "open");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await post(path + "/decision", { status, reason: reason.trim(), revision: last?.revision ?? 0 });
      onSaved();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <Dialog title={t("scan.review") + " #" + (index + 1)} onClose={onClose} wide>
    <div className="center-review">
      <strong>{[pair.a, pair.b].map(s => (s.name || s.ifcClass) + " · " + s.globalId).join(" × ")}</strong>
      <p className="muted">{t("scan.reviewHint")}</p>
      <section>
        <strong>{t("scan.decisions")}</strong>
        {history.length === 0 && <p>{t("scan.noDecision")}</p>}
        {history.map(d => <p key={d.revision}>
          <b>{t(`scan.${d.status}`)}</b> · {d.author || "—"} · {formatDate(d.createdAt)}<br />{d.reason}
        </p>)}
      </section>
      {report.canWatch && <section>
        <label>{t("scan.decision")}
          <select value={status} disabled={busy} onChange={e => setStatus(e.target.value as typeof status)}>
            {(["open", "accepted", "excluded"] as const).map(s => <option value={s} key={s}>{t(`scan.${s}`)}</option>)}
          </select>
        </label>
        <label>{t("scan.reason")}
          <textarea rows={3} maxLength={500} required value={reason} disabled={busy} onChange={e => setReason(e.target.value)} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy || !reason.trim()} onClick={() => void save()}>{t("scan.save")}</button>
      </section>}
      {ai ? <Analysis path={path} /> : <button onClick={() => setAi(true)}>{t("scan.analysis")}</button>}
    </div>
  </Dialog>;
}
