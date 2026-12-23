import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { localBimSuggestions, type BimAiJob, type BimAiPolicy, type BimAiResponse, type BimDraftInput,
  type BimEngine, type BimSuggestion } from "@sitekeep/shared";
import { Dialog } from "../../shared/ui/Dialog";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { RuleLine } from "./BepReader";
import { addSuggestions, readDesktopResult, sectionGroups } from "./analysis";
import { bepApi } from "./api";

type Props = {
  projectId:string; draft:BimDraftInput; current:string; ai?:BimAiPolicy;
  onApply(draft:BimDraftInput,id:string,message:string):void;
  onClose():void;
};
type Mode = "local" | BimEngine;
const cliNames = {codex:"Codex CLI",claude:"Claude Code CLI"};
const helperPath = "tools\\nni\\BEP-AI.cmd";

function download(job:BimAiJob) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(job)], {type:"application/json"}));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "NNI-BEP-"+job.provider+"-"+job.id.slice(0,8)+".json";
  anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

export function BepSuggestions({projectId,draft,current,ai,onApply,onClose}:Props) {
  const {t} = useTranslation("bep");
  const [mode,setMode] = useState<Mode>("local");
  const [response,setResponse] = useState<BimAiResponse|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [picked,setPicked] = useState<number[]>([]);
  const groups = useMemo(()=>sectionGroups(draft.sections),[draft]);
  const [group,setGroup] = useState(()=>Math.max(0,groups.findIndex(g=>g.some(s=>s.id===current))));
  const source = groups[group];
  const local = useMemo(()=>localBimSuggestions(draft.sections),[draft]);
  const choices = mode==="local" ? local : response?.state==="result" ? response.suggestions : null;
  const preview = response?.state==="preview" ? response : null;
  const job = response?.state==="job" ? response.job : null;
  const blocked = mode!=="local" && (!ai?.enabled || (mode!=="project" && (!ai.allowExternal || !ai.systemAllows)));
  function reset() {
    if (busy || (picked.length && !window.confirm(t("discardChoices")))) return false;
    setError("");
    setPicked([]);
    setResponse(null);
    return true;
  }
  function changeMode(next:Mode) {
    if (reset()) setMode(next);
  }
  function close() { if (reset()) onClose(); }
  async function request() {
    if (mode==="local" || busy || blocked || !source) return;
    setBusy(true);
    setError("");
    try {
      const result = await bepApi.suggest(projectId,{provider:mode,sections:source,confirmation:preview?.confirmation});
      setResponse(result);
      if (result.state==="job") download(result.job);
    } catch(e) { setError((e as Error).message); }
    finally {setBusy(false);}
  }
  async function read(file:File) {
    if (!job || busy) return;
    setError("");
    setBusy(true);
    try {
      if (file.size>400_000) throw new Error("result_size");
      const suggestions = readDesktopResult(job,await file.text(),source);
      setResponse({state:"result",suggestions});
    } catch {setError(t("badResult"));}
    finally {setBusy(false);}
  }
  function apply() {
    if (!choices || !picked.length) return;
    const selected = picked.map(i=>choices[i]);
    try {
      const next = addSuggestions(draft,selected);
      onApply(next,selected[0].sectionId,t("added",{count:selected.length}));
    } catch {setError(t("invalidRules"));}
  }
  const clause = (id:string)=>draft.sections.findIndex(s=>s.id===id)+1;
  const occupied = (item:BimSuggestion)=>draft.rules.some(r=>r.stage===item.stage && r.key===item.key);
  return <Dialog wide title={t("suggest")} onClose={close}>
    <div className="bep-editor bep-suggestions">
      <div className="bep-options">
        <label>{t("sourceMode")}
          <select value={mode} disabled={busy} onChange={e=>changeMode(e.target.value as Mode)}>
            <option value="local">{t("local")}</option>
            <option value="codex">{cliNames.codex}</option>
            <option value="claude">{cliNames.claude}</option>
            {ai?.installed && <option value="project">{t("projectModel")}</option>}
          </select>
        </label>
        {mode!=="local" && groups.length>1 && <label>{t("group")}
          <select value={group} disabled={busy} onChange={e=>{ if (reset()) setGroup(Number(e.target.value)); }}>
            {groups.map((g,i)=><option value={i} key={i}>{i+1}/{groups.length} · §{clause(g[0].id)} – §{clause(g[g.length-1].id)}</option>)}
          </select>
        </label>}
      </div>
      <p className="muted small">{mode==="local"?t("localHint"):t("aiHint")}</p>
      {blocked && <p className="notice">{t("blocked")}</p>}
      {busy && <LoadingIndicator />}
      {error && <p className="error" role="alert">{error}</p>}
      {preview && <>
        <h3>{t("checkSend")} · {preview.engine}</h3>
        <p className="notice">{t(preview.desktop?"desktop":preview.external?"outside":"inside")}</p>
        <div className="bep-evidence">{preview.sections.map(s=><section key={s.id}>
          <b>§{clause(s.id)} · {s.title}</b><p>{s.body}</p>
        </section>)}</div>
      </>}
      {job && <>
        <h3>{t("pcReady")}</h3>
        <ol>
          <li>{t("pcRun")} <code>{helperPath}</code></li>
          <li>{t("pcReview")}</li>
          <li>{t("pcImport")}</li>
        </ol>
        <label>{t("resultFile")} <input disabled={busy} type="file" accept=".json" onChange={e=>{
          const file = e.target.files?.[0];
          e.target.value="";
          if (file) void read(file);
        }} /></label>
        <button type="button" disabled={busy} onClick={()=>download(job)}>{t("again")}</button>
        <button type="button" disabled={busy} onClick={reset}>{t("newJob")}</button>
      </>}
      {choices && <>
        <p role="status"><strong>{t("found",{count:choices.length})}</strong> {t("checkSuggestions")}</p>
        {choices.map((s,i)=>{
          const duplicate = occupied(s);
          const checked = picked.includes(i);
          const label = "§"+clause(s.sectionId)+" · "+draft.sections[clause(s.sectionId)-1]?.title;
          return <div key={i} className={"bep-choice"+(checked?" selected":"")}>
            <label>
              <input type="checkbox" checked={checked} disabled={duplicate}
                aria-label={[label,t(`stage.${s.stage}`),t(`rule.${s.key}`),s.value].filter(Boolean).join(" · ")}
                onChange={()=>setPicked(checked?picked.filter(n=>n!==i):[...picked,i])} />
              <span>{label}</span>
            </label>
            <blockquote>{s.quote}</blockquote>
            <RuleLine rule={s}/>
            {duplicate && <p className="notice">{t("exists")}</p>}
          </div>;
        })}
      </>}
    </div>
    <div className="dialog-actions">
      <button type="button" disabled={busy} onClick={close}>{t("backEditor")}</button>
      {choices ? <button className="primary" type="button" disabled={!picked.length} onClick={apply}>{t("addSelected",{count:picked.length})}</button> :
        !job && <button className="primary" type="button" disabled={busy || blocked} onClick={()=>void request()}>
          {t(!preview?"checkSend":preview.desktop?"exportJob":"sendModel")}
        </button>}
    </div>
  </Dialog>;
}
