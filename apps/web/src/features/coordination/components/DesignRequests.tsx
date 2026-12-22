import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  type DesignChangeDetail, type DesignChangeOptions, type DesignChangeSummary, type ModelImpactDto,
} from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { get, post, put } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";
import { Report } from "../../nni/ReportActions";
import { checkState, code, inRegister, isLate, needsMyReview, person } from "../change-register";
import { DesignChangeForm } from "./DesignChangeForm";
import { DesignRecord } from "./DesignRecord";
import "./design-requests.css";

const root=(id:string)=>"/projects/"+id+"/design-changes";

export function CreateDesignRequest({data}:{data:ModelImpactDto}) {
  const {t}=useTranslation("coordination");
  const {id}=useProject();
  const navigate=useNavigate();
  const [options,setOptions]=useState<DesignChangeOptions>();
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  async function open() {
    setLoading(true);
    setError("");
    try {setOptions(await get<DesignChangeOptions>(root(id)+"/options?versionId="+encodeURIComponent(data.to.versionId)));}
    catch (e) {setError((e as Error).message);}
    finally {setLoading(false);}
  }
  const blocked=options && (!options.approvers.length || options.approvers.some(m=>m.id===options.userId));
  return <>
    <button className="primary" data-testid="design-create" disabled={loading} onClick={()=>void open()}>{t("proposal.create")}</button>
    {error && <span className="error" role="alert">{error}</span>}
    {options && (blocked ? options.admin
      ? <Policy options={options} onClose={()=>setOptions(undefined)} creating onSave={()=>void open()}/>
      : createPortal(<Dialog title={t("proposal.create")} onClose={()=>setOptions(undefined)}>
          <p>{t("proposal.blocked")}</p>
        </Dialog>,document.body)
      : <DesignChangeForm options={options} data={data} onClose={()=>setOptions(undefined)} onSubmit={async input=>{
          const item=await post<DesignChangeDetail>(root(id),input);
          navigate("/projects/"+id+"/coordination/requests/"+item.id);
        }}/>)}
  </>;
}

function Policy({options,onClose,onSave,creating=false}:{options:DesignChangeOptions;creating?:boolean;onClose:()=>void;onSave:()=>void}) {
  const {t}=useTranslation("coordination");
  const {id}=useProject();
  const [ids,setIds]=useState(options.approvers.length ? options.approvers.map(m=>m.id) : [""]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function save(e:FormEvent) {
    e.preventDefault();
    if (busy || ids.includes("")) return;
    setBusy(true);
    try {
      await put(root(id)+"/policy",{revision:options.revision,approverIds:ids});
      onSave();
    } catch (err) {setError((err as Error).message);setBusy(false);}
  }
  return createPortal(<Dialog title={t("design.policy")} onClose={()=>{if(!busy)onClose();}}>
    <form className="design-policy" onSubmit={save}>
      <p className="muted">{t("design.policyHint")}</p>
      {ids.map((value,i)=><div className="design-policy-line" key={i}>
        <label>{t("design.level")} {i+1}
          <select value={value} required disabled={busy} onChange={e=>setIds(ids.map((v,j)=>i===j ? e.target.value : v))}>
            <option value="">{t("design.choose")}</option>
            {options.members.map(p=><option key={p.id} value={p.id} disabled={p.id!==value && ids.includes(p.id)}>{person(p)}</option>)}
          </select>
        </label>
        {ids.length>1 && <button type="button" disabled={busy} onClick={()=>setIds(ids.filter((_,j)=>i!==j))}>{t("design.remove")}</button>}
      </div>)}
      {ids.length<Math.min(5,options.members.length) &&
        <button type="button" disabled={busy || ids.includes("")} onClick={()=>setIds([...ids,""])}>+ {t("design.add")}</button>}
      {ids.includes(options.userId) && <p className="design-alert">{t("design.blocked")}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={onClose}>{t("design.cancel")}</button>
        <button type="submit" className="primary" disabled={busy || ids.includes("") || (creating && ids.includes(options.userId))}>{t("design.save")}</button>
      </div>
    </form>
  </Dialog>,document.body);
}

export function DesignRequests({id}:{id?:string}) {
  const project=useProject();
  const base=root(project.id);
  return <div className="design-register">{id ? <DesignRecord url={base+"/"+id}/> : <Register base={base}/>}</div>;
}

const states=["review","approved","closed","rejected","withdrawn"] as const;
const views=["all","mine","approved","overdue"] as const;

function Register({base}:{base:string}) {
  const {t,i18n}=useTranslation("coordination");
  const {id}=useProject();
  const list=useLoad(()=>get<DesignChangeSummary[]>(base),[base]);
  const config=useLoad(()=>get<DesignChangeOptions>(base+"/options?register=1"),[base]);
  const [policy,setPolicy]=useState(false);
  const [saved,setSaved]=useState(false);
  const [q,setQ]=useState("");
  const [view,setView]=useState<typeof views[number]>("all");
  const [status,setStatus]=useState("");
  const [limit,setLimit]=useState(50);
  const options=config.data;
  const rows=list.data ?? [];
  const today=new Date().toLocaleDateString("sv-SE");
  const matches=(d:DesignChangeSummary,key:typeof views[number])=>key==="all" || (key==="mine" ?
    needsMyReview(d,options?.userId ?? "") : key==="overdue" ? isLate(d,today) : d.status===key);
  const filtered=rows.filter(d=>matches(d,view) && (!status || d.status===status) && inRegister(d,q));
  const current=(d:DesignChangeSummary)=>d.status==="review" ? d.approvers[d.step] :
    d.status==="approved" ? d.matched && d.currentVersion===d.verifiedVersion ? d.approvers.at(-1) : d.owner : undefined;
  const nf=new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"});
  const reportRows=rows.map(d=>{
    const pending=current(d);
    return [code(d),d.title,t(`design.${d.status}`),d.fileName+" · V"+d.fromVersion+" → V"+d.toVersion,
      person(d.owner),pending ? person(pending) : "—",d.dueDate,d.costVnd ?? t("proposal.unknown"),
      d.days ?? t("proposal.unknown"),t(`design.${checkState(d)}`)];
  });
  const project="/projects/"+id+"/coordination/";
  return <>
    <div className="row wrap">
      <div className="spacer"><h2>{t("design.title")}</h2><span className="muted">{t("design.intro")}</span></div>
      <button className="small" onClick={()=>{list.reload();config.reload();setSaved(false);}}>{t("scan.refresh")}</button>
      {options?.admin && <button data-testid="design-policy" onClick={()=>{setPolicy(true);setSaved(false);}}>{t("design.policy")}</button>}
      <Link className="btn primary" to={project+"changes"}>{t("design.new")}</Link>
    </div>
    {policy && options && <Policy options={options} onClose={()=>setPolicy(false)} onSave={()=>{
      setPolicy(false);setSaved(true);config.reload();
    }}/>}
    {saved && <div role="status" className="design-success">{t("design.saved")}</div>}
    {options && !options.approvers.length && !saved && <div className="design-alert">{t("design.noPolicy")}</div>}
    {options && options.approvers.length>0 && <div className="design-route small">
      <b>{t("proposal.chain")}</b>
      {options.approvers.map((m,i)=><span key={m.id}>{i+1}. {person(m)}</span>)}
    </div>}
    {(config.error || list.error) && <p className="error" role="alert">{config.error ?? list.error}</p>}
    {!list.error && list.data && <>
      <div className="design-stats">{views.map(key=><button key={key} data-view={key}
        aria-pressed={view===key} onClick={()=>{setView(key);setStatus("");setQ("");setLimit(50);}}>
        {t(`design.${key}`)}<strong>{rows.filter(d=>matches(d,key)).length}</strong>
      </button>)}</div>
      <section className="card">
        <div className="design-filters">
          <input type="search" aria-label={t("design.search")} placeholder={t("design.search")} value={q}
            onChange={e=>{setQ(e.target.value);setLimit(50);}}/>
          <select aria-label={t("impact.status")} value={status}
            onChange={e=>{setStatus(e.target.value);setView("all");setLimit(50);}}>
            <option value="">{t("design.all")}</option>
            {states.map(s=><option key={s} value={s}>{t(`design.${s}`)}</option>)}
          </select>
          {rows.length>0 && <div className="row wrap">
            <Report wide compact title={t("design.title")} info={t("design.full")}
              headers={[t("design.code"),t("proposal.subject"),t("impact.status"),t("design.version"),t("proposal.owner"),
                t("design.current"),t("proposal.due"),t("proposal.cost"),t("proposal.days"),t("design.result")]}
              widths={[7,13,10,14,12,10,8,11,6,9]}
              rows={reportRows} printRows={reportRows.map(row=>row.map(v=>typeof v==="number" ? nf.format(v) : v))}/>
          </div>}
        </div>
        {rows.length>0 && <p className="small muted">{t("design.full")}</p>}
        {!filtered.length && <p role="status">{t(rows.length ? "design.none" : "design.empty")}</p>}
        {filtered.slice(0,limit).map(d=>{
          const pending=current(d);
          return <article key={d.id} className="design-row">
            <div>
              <div className="row wrap"><b>{code(d)}</b><span className="design-status" data-state={d.status}>{t(`design.${d.status}`)}</span></div>
              <Link className="design-link" to={project+"requests/"+d.id}>{d.title}</Link>
              <div className="small muted">{d.fileName} · V{d.fromVersion} → V{d.toVersion}</div>
            </div>
            <div><span className="small muted">{pending ? t("design.current") : t("proposal.owner")}</span>
              <div>{person(pending ?? d.owner)}</div>
              <span className={isLate(d,today) ? "error small" : "small muted"}>{t("proposal.due")} · {d.dueDate}</span></div>
            <div><b>{d.costVnd===null ? t("proposal.unknown") : nf.format(d.costVnd)+" VND"}</b>
              <div className="muted small">{d.days===null ? t("proposal.unknown") : nf.format(d.days)+" "+t("design.signed")}</div></div>
            <Link className="btn small" to={project+"requests/"+d.id}>{t("design.record")} →</Link>
          </article>;
        })}
        {filtered.length>limit && <button onClick={()=>setLimit(limit+50)}>{t("impact.more")}</button>}
      </section>
    </>}
    {!list.data && !list.error && <p role="status">{t("design.working")}</p>}
  </>;
}
