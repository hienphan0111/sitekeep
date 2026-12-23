import { useState } from "react";
import { useTranslation } from "react-i18next";
import { qualityCodes, type QualityRun, type QualityRules } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { api } from "../../../shared/api/api";
import { get, post, put } from "../../../shared/api/client";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { Report } from "../../nni/ReportActions";
import { editRules, parseRules } from "../quality-form";
import { QualityTimeline } from "./QualityTimeline";
import { FollowupTools, QualityActionDialog, FindingActions, type QualityAction } from "./QualityFollowup";
import "./model-quality.css";

type Policy = { rules: QualityRules; revision: number; canEdit: boolean; effectiveMinimum?: number };
const qualityPath = (id: string) => "/projects/" + id + "/model-quality";

export function ModelQualityPage() {
  const project = useProject();
  const { data, error } = useLoad(()=>get<Policy>(qualityPath(project.id)),[project.id]);
  if (error) return <p role="alert" className="error">{error}</p>;
  return data ? <Workspace initial={data} /> : <LoadingIndicator />;
}

function Workspace({ initial }: { initial: Policy }) {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const path = qualityPath(project.id);
  const files = useLoad(()=>api.modelVersions(project.id),[project.id]);
  const models = (files.data ?? []).filter(m=>/\.ifc$/i.test(m.fileName));
  const [selected,setSelected] = useState("");
  const [policy,setPolicy] = useState(initial);
  const [draft,setDraft] = useState(editRules(initial.rules));
  const [saved,setSaved] = useState(false);
  const [report,setReport] = useState<QualityRun>();
  const [tick,setTick] = useState(0);
  const [message,setMessage] = useState("");
  function refresh() { files.reload(); setTick(n=>n+1); }
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const dirty = JSON.stringify(draft)!==JSON.stringify(editRules(policy.rules));
  const rules = parseRules(draft);
  const minimum = policy.effectiveMinimum ?? policy.rules.minimum;
  function field(key: Exclude<keyof QualityRules,"classification">, example="", multi=false) {
    const props = { name:key, value:draft[key], placeholder:example, spellCheck:false,
      onChange:(e: React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>) => {
        setDraft({...draft,[key]:e.target.value}); setSaved(false);
      } };
    return <label>{t(key==="requirements" ? "quality.properties" : key==="toleranceMm" ? "quality.tolerance" : `quality.${key}`)}
      {multi ? <textarea {...props} rows={3}/> : <input {...props}/>}
    </label>;
  }
  async function save() {
    if (!rules || busy) return;
    setBusy(true); setError(""); setSaved(false);
    try {
      const next = await put<Policy>(path,{ rules, revision:policy.revision });
      setPolicy(next); setDraft(editRules(next.rules)); setReport(undefined); setSaved(true);
    } catch(e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function run(id=selected,notice="") {
    if (!id || dirty || busy) return;
    setSelected(id); setMessage(notice);
    setBusy(true); setError(""); setSaved(false); setReport(undefined);
    try {
      const result = await post<QualityRun>(path+"/"+id,{});
      setReport(result); refresh();
      const current = await get<Policy>(path);
      setPolicy(current); setDraft(editRules(current.rules));
    } catch(e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="model-quality">
    <section className="card quality-start">
      <div className="row wrap">
        <h2>{t("quality.title")}</h2>
        <span className={"badge "+(minimum ? "info" : "")}>{minimum ? t("quality.gate",{n:minimum}) : t("quality.advisory")}</span>
      </div>
      <p className="muted">{t("quality.hint")}</p>
      {!project.menu?.hidden.includes("bep") && <a className="strong-link" href={"/projects/" + project.id + "/bep?view=rules"}
        target="_blank" rel="noopener noreferrer">{t("quality.higher")}</a>}
      <div className="quality-select">
        <label>{t("scan.model")}
          <select value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setMessage("");setReport(undefined);setError("");}}>
            <option value="">{t("results.choose")}</option>
            {models.map(m=><option key={m.id} value={m.id}>{m.fileName} · V{m.version} · {m.folderPath}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!selected || busy || dirty} onClick={()=>void run()}>{t("quality.run")}</button>
      </div>
      {files.error && <p className="error">{files.error}</p>}
      {files.data && !models.length && <p>{t("quality.noFile")}</p>}
      <details>
        <summary>{t("quality.policy")} · {policy.revision}</summary>
        <p>{t("quality.warning")}</p>
        {!policy.canEdit && <p>{t("quality.readOnly")}</p>}
        <fieldset disabled={busy || !policy.canEdit}>
          <div className="quality-fields">
            {field("minimum")}{field("toleranceMm")}{field("origin","0 0 0")}{field("angle","0")}
          </div>
          <p className="muted small">{t("quality.refHint")}</p>
          <div className="quality-fields wide">
            {field("requirements","IFCWALL:Pset_WallCommon.FireRating",true)}
            {field("elevations","0\n3.6",true)}{field("grids","A\n1",true)}
          </div>
          <p className="muted small">{t("quality.propertyHint")}</p>
          <label className="quality-class">
            <input type="checkbox" checked={draft.classification} onChange={e=>{setDraft({...draft,classification:e.target.checked}); setSaved(false);}}/>
            {t("quality.classify")}
          </label>
          {policy.canEdit && <div className="row wrap">
            <button className="primary" onClick={()=>void save()} disabled={!dirty || !rules}>{t("quality.save")}</button>
            <button onClick={()=>{setDraft(editRules(policy.rules)); setError("");}} disabled={!dirty}>{t("quality.reset")}</button>
          </div>}
        </fieldset>
      </details>
      {dirty && <p role="status" className={rules ? "muted" : "error"}>{t(rules ? "quality.draft" : "quality.invalid")}</p>}
      {saved && <p role="status">{t("quality.saved")}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {busy && <LoadingIndicator />}
    </section>
    {message && <p role="status" className="qa-notice">{message}</p>}
    {report && !dirty && <QualityDetails report={report} minimum={minimum} admin={policy.canEdit} reload={notice=>void run(selected,notice)} />}
    <QualityTimeline revision={policy.revision} tick={tick} refresh={refresh} disabled={dirty || busy}
      show={id=>{void run(id);document.querySelector(".quality-start")?.scrollIntoView({block:"start"});}}/>
  </div>;
}

function QualityDetails({ report:r,minimum,admin,reload }: { report:QualityRun; minimum:number; admin:boolean; reload(notice:string):void }) {
  const [action,setAction] = useState<QualityAction>();
  const { t } = useTranslation("coordination");
  const [limit,setLimit] = useState(40);
  const [filter,setFilter] = useState("");
  const pass = r.score >= minimum;
  const verdict = minimum ? t(pass ? "quality.pass" : "quality.fail") : t("quality.advisory");
  const version = r.fileName+" · V"+r.version;
  const findings = qualityCodes.reduce((n,k)=>n+r.checks[k].failed,0);
  const details = [t("quality.group"),t("quality.element"),"GlobalId",t("quality.detail")];
  const rows = r.issues.map(i=>[t(`quality.${i.code}`), i.expressId ? i.kind+" #"+i.expressId : "—",i.guid || "—",i.detail]);
  const filtered = rows.map((_,i)=>i).filter(i=>!filter || r.issues[i]!.code===filter);
  const format = (n:number)=>Number(n.toFixed(5));
  const references = [
    t("quality.frame")+" · "+(r.frame ? r.frame.origin.map(format).join(" / ")+" m · "+format(r.frame.angle)+"°" : "—"),
    t("quality.level")+" · "+(r.elevations.map(format).join(" / ") || "—"),
    t("quality.grid")+" · "+(r.grids.join(" / ") || "—"),
  ];
  const info = [
    version, t("quality.score")+" · "+r.score+"/100 · "+verdict+(minimum ? " ("+minimum+")" : ""),
    t("scan.elements")+" · "+r.elements+" · "+(r.standard ?? t("quality.noStandard")),
    t("quality.errors")+" / "+t("quality.count")+" · "+qualityCodes.filter(k=>r.checks[k].total)
      .map(k=>t(`quality.${k}`)+" "+r.checks[k].failed+"/"+r.checks[k].total).join(" · "),
    ...references, t("quality.method"), findings>500 && t("quality.limit"),
  ].filter(Boolean).join("\n");
  return <>
    <section className="card quality-result">
      <div className="quality-summary">
        <div className="quality-score" data-failed={!pass}>
          {t("quality.score")}<strong>{r.score}<small> / 100</small></strong>
          <progress max={100} value={r.score} aria-label={t("quality.score")} />
          <b>{verdict}</b>
        </div>
        <div>
          <h2>{version}</h2>
          <p>{t("scan.elements")} · {r.elements} · {r.standard ?? t("quality.noStandard")}</p>
          {references.map(s=><div className="small muted" key={s}>{s}</div>)}
        </div>
      </div>
      <p className="muted small">{t("quality.method")}</p>
      <div className="quality-groups">
        {qualityCodes.map(k=>{
          const c = r.checks[k];
          return <button key={k} data-check={k} disabled={!c.failed} aria-pressed={filter===k}
            onClick={()=>{setFilter(filter===k?"":k);setLimit(40);}}>
            <strong>{t(`quality.${k}`)}</strong>
            <span className={c.failed ? "error" : "muted"}>{c.total ? t("quality.errors")+" · "+c.failed+" / "+c.total : t("quality.na")}</span>
          </button>;
        })}
      </div>
    </section>
    <section className="card quality-findings">
      <div className="row wrap">
        <h2>{t("quality.errors")} · {findings}</h2>
        {filter && <button onClick={()=>{setFilter("");setLimit(40);}}>{t("scan.all")}</button>}
        <span className="spacer"/>
        <small>{t("scan.allRows")}</small>
        <Report title={t("quality.title")} headers={details} info={info} rows={rows.slice(0,500)} widths={[21,21,25,33]} compact wide />
      </div>
      <FollowupTools report={r} admin={admin} indices={filtered} open={setAction}/>
      {action && <QualityActionDialog report={r} action={action} onClose={()=>setAction(undefined)} onSaved={reload}/>}
      {findings>500 && <p>{t("quality.limit")}</p>}
      {!findings && <p>{t("quality.none")}</p>}
      {filter && !filtered.length && <p>{t("quality.limit")}</p>}
      {!!filtered.length && <div className="quality-table"><table>
        <thead><tr>{details.map(s=><th key={s}>{s}</th>)}<th>{t("followup.title")}</th></tr></thead>
        <tbody>{filtered.slice(0,limit).map(i=><tr key={i}>{rows[i]!.map((v,j)=><td key={j}>{v}</td>)}
          <td><FindingActions report={r} index={i} open={setAction}/></td></tr>)}</tbody>
      </table></div>}
      {filtered.length>limit && <button onClick={()=>setLimit(limit+40)}>{t("quality.more")}</button>}
    </section>
  </>;
}
