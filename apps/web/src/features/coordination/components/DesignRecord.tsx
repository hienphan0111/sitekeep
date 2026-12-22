import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { viewerFor, viewerPath, type DesignAction, type DesignChangeDetail, type DesignVerification } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { formatDate } from "../../../shared/api/api";
import { get, post } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";
import { code, person, checkState } from "../change-register";
import { ChangeCosts } from "./BoqLinks";
import { DesignExport } from "./DesignExport";
import { viewerLink } from "../model-impact";

export function DesignRecord({url}:{url:string}) {
  const {t,i18n}=useTranslation("coordination");
  const {id}=useProject();
  const {data:d,error,reload,setData}=useLoad(()=>get<DesignChangeDetail>(url),[url]);
  const [action,setAction]=useState<DesignAction>();
  const back="/projects/"+id+"/coordination/requests";
  const nf=new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"});
  const nav=<div className="row wrap">
    <Link to={back}>← {t("design.back")}</Link><div className="spacer"/>
    {d && !error && <DesignExport item={d}/>}
    <button onClick={reload} className="small">{t("scan.refresh")}</button>
  </div>;
  if (error || !d) return <>{nav}{error ? <p className="error" role="alert">{error}</p> : <p role="status">{t("design.working")}</p>}</>;
  const checks=new Map(d.verification?.results.map(r=>[r.guid,r]));
  const progress=d.verification?.results.filter(r=>r.result==="matched").length ?? 0;
  const compare=(from:string,to:string)=>"/projects/"+id+"/coordination/changes?"+new URLSearchParams({from,to});
  const stage=(index:number)=>{
    if (d.events.some(e=>e.action==="approve" && e.step===index)) return "completed";
    if (d.status!=="review") return "halted";
    return d.step===index ? "current" : "queued";
  };
  return <>
    {nav}
    <section className="card design-head">
      <div className="row wrap">
        <b>{code(d)}</b><span className="design-status" data-state={d.status}>{t(`design.${d.status}`)}</span>
        <div className="spacer"/>
        <Link to={compare(d.from,d.to)}>{d.fileName} · V{d.fromVersion} → V{d.toVersion} ↗</Link>
      </div>
      <div className="row wrap">
        <div className="spacer">
          <h2>{d.title}</h2><span className="small muted">{t("design.author")} · {person(d.creator)} · {formatDate(d.createdAt)}</span>
        </div>
        {d.actions.map(a=><button key={a} data-action={a}
          className={a==="withdraw" ? "" : a==="reject" ? "danger" : "primary"}
          onClick={()=>setAction(a)}>{t(`design.${a}`)}{a==="verify" && " · V"+d.currentVersion}</button>)}
      </div>
      <ol className="design-stages" aria-label={t("proposal.chain")}>
        {d.approvers.map((m,i)=><li key={m.id} data-stage={stage(i)}>
          <strong>{i+1}</strong>
          <div><b>{person(m)}</b><div className="small">{t(`design.${stage(i)}`)}</div></div>
        </li>)}
      </ol>
    </section>
    <div className="design-columns">
      <div className="design-main">
        <section className="card">
          <h2>{t("design.basis")}</h2>
          <div className="design-facts">
            <div><small>{t("proposal.owner")}</small><b>{person(d.owner)}</b></div>
            <div><small>{t("proposal.due")}</small><b>{d.dueDate}</b></div>
            <div><small>{t("proposal.cost")}</small><b>{d.costVnd===null ? t("proposal.unknown") : nf.format(d.costVnd)}</b></div>
            <div><small>{t("proposal.days")}</small><b>{d.days===null ? t("proposal.unknown") : nf.format(d.days)}</b></div>
          </div>
          <div className="small muted">{t("design.estimates")}</div>
          <dl className="design-scope">
            <dt>{t("proposal.why")}</dt><dd>{d.justification}</dd>
            <dt>{t("proposal.impact")}</dt><dd>{d.impact}</dd>
            <dt>{t("proposal.disciplines")}</dt><dd>{d.disciplines.map(v=>t(`scan.${v}`)).join(" · ")}</dd>
            <dt>{t("design.files")}</dt>
            <dd>{!d.drawings.length && t("design.noFiles")}
              {d.drawings.map(f=>{
                const label=f.fileName+" · V"+f.version;
                return <div key={f.versionId}>{viewerFor(f.fileName).kind==="none" ? label :
                  <Link to={viewerPath(id,f.fileName,f.versionId)}>{label} ↗</Link>} <span className="small muted">{f.folderPath}</span></div>;
              })}</dd>
          </dl>
        </section>
        <section className="card">
          <div className="row wrap">
            <h2 className="spacer">{t("proposal.elements")} · {d.targets.length}</h2>
            <Link className="btn small" to={viewerLink(id,d.from,d.to)!}>{t("impact.overlay")}</Link>
          </div>
          <div className="design-targets">
            {d.targets.map(target=>{
              const check=checks.get(target.guid);
              return <div className="design-target" key={target.guid}>
                <div>
                  <b>{t(`impact.${target.kind}`)} · {target.name || target.ifcClass}</b>
                  <div className="small muted">{target.ifcClass} · {target.storey ?? t("impact.noFloor")} · {target.guid}</div>
                </div>
                {check && <span className="small" data-check={check.result}>{t(`design.${check.reason}`)}</span>}
                <Link className="btn small" to={viewerLink(id,d.from,d.to,target)!}>{t("scan.open3d")}</Link>
              </div>;
            })}
          </div>
        </section>
      </div>
      <aside className="design-main">
        <ChangeCosts item={d}/>
        {(d.status==="approved" || d.status==="closed") && <section className="card design-check">
          <h2>{t("design.check")}</h2>
          {d.verification && <>
            <Link to={compare(d.to,d.verification.versionId)}>V{d.toVersion} → V{d.verification.version} ↗</Link>
            <p data-check={d.matched ? "matched" : "uncertain"}><b>{t("design.matched")} · {progress}/{d.targetCount}</b></p>
          </>}
          {d.status==="approved" && <>
            {checkState(d)==="outdated" && <p className="design-alert">{t("design.outdated")}</p>}
            {d.currentVersion===d.toVersion ? <p>{t("design.waiting")}</p> :
              <div className="small muted">{t("design.latest")} · V{d.currentVersion}</div>}
            <p className="small muted">{t("design.checkHint")}</p>
          </>}
        </section>}
        <section className="card">
          <h2>{t("design.history")}</h2>
          <ol className="design-timeline">
            {d.events.slice().reverse().map((e,i)=><li key={i}>
              <b>{t(`design.${e.action}`)}{(e.action==="approve" || e.action==="reject") && " · "+t("design.level")+" "+(e.step+1)}</b>
              <div>{person(e.actor)}</div>
              <time className="small muted" dateTime={e.at}>{formatDate(e.at)}</time>
              {e.note && <p>{e.note}</p>}
              {e.verification && <Evidence check={e.verification}/>}
            </li>)}
          </ol>
        </section>
      </aside>
    </div>
    {action && <Decision action={action} data={d} url={url} close={()=>setAction(undefined)}
      done={item=>{setAction(undefined);setData(item);}}/>}
  </>;
}

function Evidence({check}:{check:DesignVerification}) {
  const {t}=useTranslation("coordination");
  const matched=check.results.filter(r=>r.result==="matched").length;
  return <details className="small">
    <summary>V{check.version} · {t("design.matched")} {matched}/{check.results.length}</summary>
    {check.results.map(r=><div key={r.guid} data-check={r.result}>{r.guid} · {t(`design.${r.reason}`)}</div>)}
  </details>;
}

function Decision({action,data,url,close,done}:{action:DesignAction;data:DesignChangeDetail;url:string;
  close:()=>void;done:(updated:DesignChangeDetail)=>void}) {
  const {t}=useTranslation("coordination");
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState("");
  const [error,setError]=useState("");
  async function submit(e:FormEvent) {
    e.preventDefault();
    if (busy || !note.trim()) return;
    setBusy(true);
    try {
      const updated=await post<DesignChangeDetail>(url+"/action",{action,note:note.trim(),revision:data.revision,
        versionId:action==="verify" ? data.latestId : undefined});
      done(updated);
    } catch (e) {setError((e as Error).message);setBusy(false);}
  }
  return createPortal(<Dialog title={t(`design.${action}`)+" · "+code(data)} onClose={()=>{if(!busy)close();}}>
    <form className="design-decision" onSubmit={submit}>
      <strong>{data.title}</strong>
      {(action==="verify" || action==="close") &&
        <p>{data.fileName} · V{data.toVersion} → V{data.currentVersion}</p>}
      <p className="muted">{t(action==="verify" ? "design.checkHint" : "design.confirmHint")}</p>
      <label>{t("design.note")}
        <textarea name="note" autoFocus required value={note} onChange={e=>setNote(e.target.value)} rows={4} maxLength={2000} disabled={busy}/>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={close}>{t("design.cancel")}</button>
        <button type="submit" className="primary" disabled={busy || !note.trim()}>{t(busy ? "design.working" : "design.confirm")}</button>
      </div>
    </form>
  </Dialog>,document.body);
}
