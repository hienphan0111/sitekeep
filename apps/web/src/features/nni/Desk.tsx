import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useLoad } from "../../app/context/project";
import { api, formatDate } from "../../shared/api/api";
import { useAuth } from "../../app/context/auth";
import { get, post } from "../../shared/api/client";
import { kinds, matches, states, summarize } from "./register";
import { RegisterExport } from "./ReportActions";
import {AssistantSources} from "./AssistantSources";
import {copyWithCitations,sourcePins,type AssistantSource} from "./assistant-context";
import "./desk.css";

type CliStatus = "ready" | "missing" | "login" | "blocked";
type Providers = { ollama: boolean; codex: CliStatus; claude: CliStatus };
const choices = ["keyword", "ollama", "codex", "claude"] as const;
type Provider = typeof choices[number];

const modes=["quote","summary","compare","technical","rfi","minutes","report","requirements","drawing"] as const;
type Mode=typeof modes[number];
type Turn={question:string;answer:string;sources:Answer["sources"]};
type Answer = {
  answer: string | null;
  truncated: boolean;
  sources: AssistantSource[];
  state?: "preview" | "answered" | "failed" | "noMatch" | "blocked" | "noEvidence" | "needPair" | "selectionChanged" | "missingText" | "localDisabled" | "localFailed";
  preview?: {previous?:string[]; question: string; evidence: {ref: number; snippet: string}[]};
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
  const [mode,setMode]=useState<Mode>("quote");
  const [keywords,setKeywords]=useState("");
  const [turns,setTurns]=useState<Turn[]>([]);
  const [selected,pin]=useState<AssistantSource[]>([]);
  const [copied,setCopied]=useState(false);
  const [result, setResult] = useState<Answer>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const provider = choice ?? (providers.data?.ollama ? "ollama" : "keyword");
  const cloud = provider === "codex" || provider === "claude";
  const drafting=provider!=="keyword" && mode!=="quote";
  const needPair=drafting&&mode==="compare"&&selected.length<2;
  const status = cloud ? providers.data?.[provider] : undefined;
  const unavailable = cloud ? status !== "ready" : provider === "ollama" && !providers.data?.ollama;
  const name = t(provider);
  function clear() {
    setResult(undefined);
    setCopied(false);
    setError("");
  }
  function reset() {
    clear();
    setQuestion("");
    pin([]);
    setKeywords("");
    setTurns([]);
  }
  function change(value: Provider) {
    clear();
    setTurns([]);
    setMode("quote");
    setKeywords("");
    setChoice(value);
    try { localStorage.setItem(storageKey, value); } catch { /* private browsing */ }
  }
  async function search(confirmation?: string) {
    if (busy || unavailable || needPair || question.trim().length < 2) return;
    setBusy(true);
    setChoice(provider);
    clear();
    try {
      setResult(await post<Answer>(url, {question,provider,confirmation,selected:sourcePins(selected),
        ...(drafting ? {task:mode,keywords,previous:turns.map(turn=>turn.question)} : {})}));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return <section className="nni-lookup">
    {provider!=="keyword" && <div className="nni-modes row wrap">
      <label htmlFor="nni-mode">{t("mode")}</label>
      <select id="nni-mode" disabled={busy} value={mode} onChange={e=>{
        setMode(e.target.value as Mode); clear(); setTurns([]);
      }}>{modes.map(m=><option key={m} value={m}>{t(m)}</option>)}</select>
      {drafting && <input aria-label={t("keywords")} placeholder={t("keyHint")} maxLength={120} disabled={busy}
        value={keywords} onChange={e=>{setKeywords(e.target.value);clear();}} />}
      {drafting && (turns.length>0 || result) && <button disabled={busy} onClick={reset}>{t("reset")}</button>}
    </div>}
    <AssistantSources url={url} selected={selected} disabled={busy} change={sources=>{
      pin(sources);clear();setTurns([]);
    }}/>
    {needPair&&<p className="small muted">{t("needPair")}</p>}
    <details className="nni-terms">
      <summary>{t("bimGlossary")}</summary>
      <dl>{(["termCDE","termEIR","termBEP","termRFI","termWIP","termMIDP","termTIDP"] as const).map(term=>
        <div key={term}><dt>{term==="termRFI"?t("rfiShort"):term.slice(4)}</dt><dd>{t(term)}</dd></div>)}</dl>
    </details>
    {drafting && mode==="drawing" && <p className="small muted">{t("textOnly")}</p>}
    {turns.map((turn,i)=><details className="nni-history" key={i}>
      <summary>{turn.question}</summary><p>{turn.answer}</p>
      {turn.sources.map((s,j)=><div key={j}>[{j+1}] {s.name} · V{s.version}</div>)}
    </details>)}
    <form className="row wrap" onSubmit={e => { e.preventDefault(); void search(); }}>
      <label htmlFor="nni-question">{t("ask")}</label>
      <select id="nni-provider" aria-label={t("provider")} value={provider} disabled={busy}
        onChange={e => change(e.target.value as Provider)}>
        {choices.map(item => <option key={item} value={item}>{t(item)}</option>)}
      </select>
      <input type="search" autoFocus={!!suggested} id="nni-question" value={question} disabled={busy} minLength={2} maxLength={160}
        placeholder={t("prompt")} onChange={e => { setQuestion(e.target.value); clear(); }} />
      <button className="primary" data-testid="nni-submit" disabled={busy || unavailable || needPair || question.trim().length < 2}>
        {busy ? t("waiting") : t(cloud ? "previewButton" : drafting ? "draftLocal" : "askButton")}
      </button>
    </form>
    <div aria-live="polite" aria-busy={busy}>
      {cloud && <p className="muted small">{status === "login" ? t(provider === "codex" ? "codexLogin" : "claudeLogin")
        : status ? t(status) : providers.error || "…"}</p>}
      {provider === "ollama" && unavailable && <p className="muted small">{t("needOllama")}</p>}
      {error && <p className="error">{error}</p>}
      {result?.preview && result.confirmation && <div className="nni-preview">
        <strong>{t("previewTitle", {provider: name})}</strong>
        {!!result.preview.previous?.length && <p>{t("prior")} · {result.preview.previous.join("\n")}</p>}
        <p>{result.preview.question}</p>
        {result.preview.evidence.map(e => <p className="small" key={e.ref}>[{e.ref}] {e.snippet}</p>)}
        <div className="row wrap">
          <button className="primary" data-testid="nni-confirm" onClick={() => void search(result.confirmation)}>{t("confirmCli", {provider: name})}</button>
          <button onClick={clear}>{t("cancelCli")}</button>
        </div>
      </div>}
      {result?.state === "failed" && <p className="error">{t("cliFailed")}</p>}
      {result?.state && result.state!=="preview" && result.state!=="answered" && result.state!=="failed" &&
        <p className="small" role="status">{t(result.state)}</p>}
      {result?.answer && <><p className="muted small">{t(drafting?"draft":"answer", {provider: name})}</p>
        <p className="nni-answer">{result.answer}</p>
        {drafting && <div className="row wrap">
          <button onClick={()=>{
            setTurns(old=>[...old,{question,answer:result.answer!,sources:result.sources}].slice(-2));
            if (!keywords.trim()) setKeywords(question.slice(0,120));
            setQuestion(""); clear(); document.getElementById("nni-question")?.focus();
          }}>{t("follow")}</button>
          <button onClick={async()=>{try {await navigator.clipboard.writeText(copyWithCitations(result.answer!,result.sources,t("sources"),t("page")));setCopied(true);}
            catch {setError(t("copyFailed"));}}}>{t(copied?"copied":"copyDraft")}</button>
        </div>}</>}
      {result&&(!result.state||!!result.sources.length)&&<p className="small">{t(result.sources.length ? (selected.length?"selectedExcerpts":"sources") : "empty")}</p>}
      <div className={selected.length>1?"nni-source-grid":undefined}>
      {result?.sources.map((s, i) => <div key={s.id+"-"+i} className="nni-source">
        <Link to={`/projects/${pid}/files?file=${s.id}`}>[{i + 1}] {s.name} · V{s.version}</Link>
        <div className="muted small">{s.folder} {s.page && <> · {t("page")} {s.page}</>}</div>
        {s.snippet && <div>{s.snippet}</div>}
      </div>)}
      </div>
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
      <div className="row wrap">
        <span className="muted small">{t("resultCount",{n:filtered.length})}</span>
        <div className="spacer" />
        <Link className="btn small" to={`/projects/${pid}/works?bolum=gonderimler`}>{t("transmittal")}</Link>
        {filtered.length>0 && <RegisterExport items={filtered} />}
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
