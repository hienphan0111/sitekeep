import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useLoad } from "../../app/context/project";
import { api, formatDate } from "../../shared/api/api";
import { post } from "../../shared/api/client";
import { kinds, matches, states, summarize } from "./register";
import "./desk.css";

type Answer = {
  answer: string | null;
  truncated: boolean;
  sources: {id: string; name: string; folder: string; version: number; page?: number; snippet?: string}[];
};

function Assistant({ pid }: { pid: string }) {
  const { t } = useTranslation("works", { keyPrefix: "nni" });
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<Answer>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function search() {
    if (busy || question.trim().length < 2) return;
    setBusy(true);
    setResult(undefined);
    setError("");
    try {
      setResult(await post<Answer>(`/projects/${pid}/document-assistant`, { question }));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return <section className="nni-lookup">
    <form className="row wrap" onSubmit={e => { e.preventDefault(); void search(); }}>
      <label htmlFor="nni-question">{t("ask")}</label>
      <input type="search" id="nni-question" value={question} disabled={busy} minLength={2} maxLength={160}
        placeholder={t("prompt")} onChange={e => { setQuestion(e.target.value); setResult(undefined); setError(""); }} />
      <button className="primary" disabled={busy || question.trim().length < 2}>{busy ? "…" : t("askButton")}</button>
    </form>
    <div aria-live="polite" aria-busy={busy}>
      {error && <p className="error">{error}</p>}
      {result?.answer && <><p className="muted small">{t("answer")}</p><p>{result.answer}</p></>}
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
    <Assistant pid={pid} />
  </section>;
}
