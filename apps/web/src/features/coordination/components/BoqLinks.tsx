import { useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { BoqLink, BoqReport, DesignChangeDetail } from "@sitekeep/shared";
import { useLoad,useProject } from "../../../app/context/project";
import { ApiError,get,post } from "../../../shared/api/client";
import { formatDate } from "../../../shared/api/api";
import { Dialog } from "../../../shared/ui/Dialog";
import { reportUrl,unitLabel } from "../boq-report";

function useLinks(changeId:string) {
  const {id}=useProject();
  const path="/projects/"+id+"/boq/changes/"+changeId;
  const result=useLoad(async()=>{
    try {return await get<BoqLink[]>(path+"/links");}
    catch (e) {
      if (e instanceof ApiError && (e.status===403 || e.status===404)) return null;
      throw e;
    }
  },[path]);
  return {...result,path};
}

function Snapshots({links}:{links:BoqLink[]}) {
  const {t,i18n}=useTranslation("coordination");
  const nf=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
  const signed=new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"});
  return <>{links.map(item=><details key={item.id} className="boq-snapshot">
    <summary>{t("boq.revision")} #{item.revision} · <b>{signed.format(item.delta)} VND</b></summary>
    <div className="small muted">{formatDate(item.createdAt)} · {item.createdBy}</div>
    <p>{nf.format(item.before)} → {nf.format(item.after)} VND</p>
    {item.lines.map(line=><div className="boq-snapshot-line" key={line.code}>
      <b>{line.code} · {line.name}</b>
      <div>{nf.format(line.beforeQuantity)} → {nf.format(line.afterQuantity)} {unitLabel(line.unit,t("boqEdit.count"))}
        {" × "}{nf.format(line.price)} VND</div>
      <span>{t("impact.delta")} · {signed.format(line.delta)} VND</span>
      {line.source && <div className="small muted">{line.source}</div>}
    </div>)}
  </details>)}</>;
}

export function ChangeCosts({item}:{item:DesignChangeDetail}) {
  const {t}=useTranslation("coordination");
  const {id}=useProject();
  const {data,error}=useLinks(item.id);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return null;
  return <section className="card">
    <div className="row wrap"><h2 className="spacer">{t("boq.linkTitle")}</h2>
      <Link className="btn small" data-testid="boq-change" to={reportUrl(id,item.to,item.from,item.id)}>
        {t(item.status==="approved" || item.status==="review" ? "boq.linkOpen" : "boq.readOnly")} →
      </Link>
    </div>
    <Snapshots links={data}/>
  </section>;
}

export function LinkCosts({report}:{report:BoqReport & {change:NonNullable<BoqReport["change"]>}}) {
  const {t,i18n}=useTranslation("coordination");
  const {id}=useProject();
  const change=report.change;
  const {data,error,path,setData}=useLinks(change.id);
  const [open,setOpen]=useState(false);
  const [saving,setSaving]=useState(false);
  const [failure,setFailure]=useState("");
  const linked=data?.some(r=>r.revision===report.revision);
  const money=(n:number|null)=>n===null ? "—" : new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"}).format(n)+" VND";
  async function save() {
    if (!data || saving || linked) return;
    setSaving(true);setFailure("");
    try {
      const item=await post<BoqLink>(path+"/link",{revision:report.revision});
      setData([item,...data]);setOpen(false);
    } catch (e) {setFailure((e as Error).message);}
    finally {setSaving(false);}
  }
  return <section className="card boq-scope">
    <div className="row wrap">
      <div className="spacer">
        <Link to={"/projects/"+id+"/coordination/requests/"+change.id}>DCR-{change.number} · {change.title} ↗</Link>
        <div className="muted small">{t("boq.within")} · {t("boq.estimate")} {money(change.costVnd)}</div>
      </div>
      {linked ? <b role="status" className="boq-good">{t("boq.linked")}</b> :
        change.canLink && data && <button className="primary" data-testid="boq-link" onClick={()=>setOpen(true)}>{t("boq.save")}</button>}
      <Link className="btn small" to={reportUrl(id,report.to.id,report.from?.id)}>{t("boq.scope")}</Link>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {data && data.length>0 && <details><summary>{t("boq.history")} · {data.length}</summary><Snapshots links={data}/></details>}
    {open && createPortal(<Dialog title={t("boq.save")+" · DCR-"+change.number} onClose={()=>{if(!saving)setOpen(false);}}>
      <p>{change.title} · V{report.from?.version} → V{report.to.version}</p>
      <strong>{t("impact.delta")} · {money(report.delta)}</strong>
      <p>{t("boq.confirm")}</p>
      {failure && <p role="alert" className="error">{failure}</p>}
      <div className="dialog-actions">
        <button disabled={saving} onClick={()=>setOpen(false)}>{t("design.cancel")}</button>
        <button className="primary" disabled={saving} onClick={()=>void save()}>{t("design.confirm")}</button>
      </div>
    </Dialog>,document.body)}
  </section>;
}
