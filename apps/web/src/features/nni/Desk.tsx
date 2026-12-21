import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useLoad } from "../../app/context/project";
import { api, formatDate } from "../../shared/api/api";
import { useAuth } from "../../app/context/auth";
import { get, post } from "../../shared/api/client";
import { kinds, matches, states, summarize } from "./register";
import "./desk.css";

type CliStatus = "ready" | "missing" | "login" | "blocked";
type Providers = { ollama: boolean; codex: CliStatus; claude: CliStatus };
const choices = ["keyword", "ollama", "codex", "claude"] as const;
type Provider = typeof choices[number];

type Answer = {
  answer: string | null;
  truncated: boolean;
  sources: {id: string; name: string; folder: string; version: number; page?: number; snippet?: string}[];
  state?: "preview" | "answered" | "failed" | "noMatch" | "blocked" | "noEvidence";
  preview?: {question: string; evidence: {ref: number; snippet: string}[]};
  confirmation?: string;
};

function Assistant({ pid }: { pid: string }) {
  const { t } = useTranslation("works", { keyPrefix: "nni" });
  const { user } = useAuth();
  const [params] = useSearchParams();
  // Revit can suggest a provider. Never import a prompt or submit from a link.
  const suggested = choices.find(item => item === params.get("assistant"));
  const url = `/projects/${pid}/document-assistant`;
  const storageKey = `nni-provider:${user?.id}:${pid}`;
  const providers = useLoad(() => get<Providers>(url + "/providers"), [url, user?.id]);
  const [choice, setChoice] = useState<Provider | undefined>(() => {
    if (suggested) return suggested;
    try { return choices.find(item => item === localStorage.getItem(storageKey)); }
    catch { return undefined; }
  });
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<Answer>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const provider = choice ?? (providers.data?.ollama ? "ollama" : "keyword");
  const cloud = provider === "codex" || provider === "claude";
  const status = cloud ? providers.data?.[provider] : undefined;
  const unavailable = cloud ? status !== "ready" : provider === "ollama" && !providers.data?.ollama;
  const name = t(provider);
  function clear() {
    setResult(undefined);
    setError("");
  }
  function change(value: Provider) {
    clear();
    setChoice(value);
    try { localStorage.setItem(storageKey, value); } catch { /* private browsing */ }
  }
  async function search(confirmation?: string) {
    if (busy || unavailable || question.trim().length < 2) return;
    setBusy(true);
    setChoice(provider);
    clear();
    try {
      setResult(await post<Answer>(url, { question, provider, confirmation }));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return <section className="nni-lookup">
    <form className="row wrap" onSubmit={e => { e.preventDefault(); void search(); }}>
      <label htmlFor="nni-question">{t("ask")}</label>
      <select id="nni-provider" aria-label={t("provider")} value={provider} disabled={busy}
        onChange={e => change(e.target.value as Provider)}>
        {choices.map(item => <option key={item} value={item}>{t(item)}</option>)}
      </select>
      <input type="search" autoFocus={!!suggested} id="nni-question" value={question} disabled={busy} minLength={2} maxLength={160}
        placeholder={t("prompt")} onChange={e => { setQuestion(e.target.value); clear(); }} />
      <button className="primary" disabled={busy || unavailable || question.trim().length < 2}>
        {busy ? t("waiting") : t(cloud ? "previewButton" : "askButton")}
      </button>
    </form>
    <div aria-live="polite" aria-busy={busy}>
      {cloud && <p className="muted small">{status === "login" ? t(provider === "codex" ? "codexLogin" : "claudeLogin")
        : status ? t(status) : providers.error || "…"}</p>}
      {provider === "ollama" && unavailable && <p className="muted small">{t("needOllama")}</p>}
      {error && <p className="error">{error}</p>}
      {result?.preview && result.confirmation && <div className="nni-preview">
        <strong>{t("previewTitle", {provider: name})}</strong>
        <p>{result.preview.question}</p>
        {result.preview.evidence.map(e => <p className="small" key={e.ref}>[{e.ref}] {e.snippet}</p>)}
        <div className="row wrap">
          <button className="primary" onClick={() => void search(result.confirmation)}>{t("confirmCli", {provider: name})}</button>
          <button onClick={clear}>{t("cancelCli")}</button>
        </div>
      </div>}
      {result?.state === "failed" && <p className="error">{t("cliFailed")}</p>}
      {(result?.state === "blocked" || result?.state === "noEvidence" || result?.state === "noMatch") &&
        <p className="small">{t(result.state)}</p>}
      {result?.answer && <><p className="muted small">{t("answer", {provider: name})}</p><p>{result.answer}</p></>}
      {result && <p className="small">{t(result.sources.length ? "sources" : "empty")}</p>}
      {result?.sources.map((s, i) => <div key={s.id} className="nni-source">
        <Link to={`/projects/${pid}/files?file=${s.id}`}>[{i + 1}] {s.name} · V{s.version}</Link>
        <div className="muted small">{s.folder} {s.page && <> · {t("page")} {s.page}</>}</div>
        {s.snippet && <div>{s.snippet}</div>}
      </div>)}
      {result?.truncated && <p className="small">{t("limited")}</p>}
    </div>
  </section>;
}

export function Desk({ pid }: { pid: string }) {
  const { t } = useTranslation("works", { keyPrefix: "nni" });
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(5);
  const reviews = useLoad(() => api.reviews(pid), [pid]);
  const counts = summarize(reviews.data ?? []);
  const files = useLoad(async () => {
    const r = await api.runReportQueries(pid, [{ id: "states", spec: { dataset: "files",
      groupBy: ["folderState"], metrics: [{op:"count", as:"total"}] } }]);
    if (r.errors.states) throw new Error(r.errors.states);
    return r.results.states ?? [];
  }, [pid]);
  const filtered = reviews.data?.filter(r => matches(r, kind, status, query)) ?? [];
  function refresh() {
    reviews.setData(null);
    files.setData(null);
    reviews.reload();
    files.reload();
  }
  return <section className="card nni-desk" aria-labelledby="nni-heading">
    <div className="row wrap">
      <h2 id="nni-heading">{t("title")}</h2>
      <div className="spacer" />
      <button className="small" onClick={refresh}>{t("refresh")}</button>
      <Link className="btn small" to={`/projects/${pid}/files?inceleme=1`}>{t("start")}</Link>
    </div>
    {files.error && <p className="error">{files.error}</p>}
    {files.data && <div className="nni-states" aria-label={t("files")}>
      <Link to={`/projects/${pid}/reports?view=lists&dataset=files`}>{t("files")}</Link>
      {states.map(state => <span key={state}><b>{String(files.data?.find(r => r.folderState === state)?.total ?? 0)}</b> {t(state)}</span>)}
    </div>}
    {reviews.error && <p className="error">{reviews.error}</p>}
    {reviews.data && <>
      <div className="nni-totals">
        {Object.entries(counts).map(([key, n]) =>
          <button key={key} data-status={key} aria-pressed={key === status} onClick={() => { setStatus(status === key ? "" : key); setLimit(5); }}>
            <strong className={key === "overdue" && n ? "error" : ""}>{n}</strong>{t(key as keyof typeof counts)}
          </button>)}
      </div>
      <div className="nni-filters">
        <select aria-label={t("allTypes")} value={kind} onChange={e => { setKind(e.target.value); setLimit(5); }}>
          <option value="">{t("allTypes")}</option>
          {kinds.map(k => <option key={k} value={k}>{k} · {t(k)}</option>)}
        </select>
        <select aria-label={t("any")} value={status} onChange={e => { setStatus(e.target.value); setLimit(5); }}>
          <option value="">{t("any")}</option>
          {Object.keys(counts).map(k => <option key={k} value={k}>{t(k as keyof typeof counts)}</option>)}
        </select>
        <input type="search" aria-label={t("query")} placeholder={t("query")} value={query} onChange={e => { setQuery(e.target.value); setLimit(5); }} />
      </div>
      {filtered.slice(0, limit).map(r => <div className="nni-row" key={r.id}>
        <div><Link to={`/projects/${pid}/reviews/${r.id}`}>{r.code ?? "#" + r.number} · {r.name}</Link>
          <div className="muted small">{r.templateName}</div></div>
        {r.status === "running" ? <>
          <span>{t("step")} {r.stepIndex + 1}/{r.stepCount} · {r.stepName}</span>
          <span className={r.overdue ? "error" : ""}>{r.stepDueAt && <>{t("due")} {formatDate(r.stepDueAt)}</>}</span>
        </> : <span>{t(r.status)}</span>}
      </div>)}
      {filtered.length > limit && <button className="small" onClick={() => setLimit(limit + 10)}>{t("more")}</button>}
      {!filtered.length && <p className="small muted">{t(reviews.data.length ? "none" : "intro")}</p>}
    </>}
    {!reviews.data && !reviews.error && <p role="status">…</p>}
    <Assistant key={pid} pid={pid} />
  </section>;
}
