import {useMemo} from "react";
import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {daysBetween,type BoqReport} from "@sitekeep/shared";
import {useLoad,useProject} from "../../app/context/project";
import {ApiError,get} from "../../shared/api/client";
import {reportUrl} from "../coordination/boq-report";
import {cashflow,type Task} from "./timeline";
import {dmy} from "./Gantt";

export function Cashflow({version,tasks,asOf}:{version:string;tasks:Task[];asOf:string}){
  const {id}=useProject();
  const {t,i18n}=useTranslation("schedule",{keyPrefix:"timeline"});
  const {data,error,reload}=useLoad(async()=>{
    try {return await get<BoqReport>("/projects/"+id+"/boq/report?to="+version);}
    catch(e){if (e instanceof ApiError && e.status===403) return false;throw e;}
  },[id,version]);
  const curve=useMemo(()=>data ? cashflow(tasks,asOf,data.after) : null,[tasks,asOf,data]);
  if (data===false) return <p className="card">{t("forbidden")}</p>;
  const link=<Link className="btn small" to={reportUrl(id,version)} target="_blank" rel="noopener">{t("boq")} ↗</Link>;
  if (error) return <div className="row wrap"><span role="alert" className="error">{error}</span>
    <button onClick={reload}>{t("refresh")}</button></div>;
  if (!data) return <p role="status">{t("loading")}</p>;
  if (!curve) return <div className="card row wrap"><span className="spacer">{t("incomplete")}</span>{link}</div>;
  const {points,scheduled,unscheduled,atDate}=curve;
  const nf=new Intl.NumberFormat(i18n.language);
  const format=(value:number|null)=>value===null ? "—" : nf.format(value);
  const first=points[0].date,last=points.at(-1)!.date;
  const span=daysBetween(first,last);
  const x=(d:string)=>100*daysBetween(first,d)/span;
  const y=(v:number)=>100-100*v/Math.max(scheduled,1);
  const path=(key:"earned"|"planned")=>points.filter(p=>p[key]!==null).map(p=>x(p.date)+","+y(p[key]!)).join(" ");
  const variance=atDate.earned!-atDate.planned;
  return <section className="card tl-panel" data-testid="timeline-curve">
    <div className="row wrap">
      <h2 className="spacer">{t("money")} · VND</h2>
      <span className="small muted">{t("rates")} #{data.revision} · {t("asOf")} {dmy(asOf)}</span>
      {link}
    </div>
    <div className="tl-stats">
      <div>{t("scheduled")}<strong>{format(scheduled)}</strong><small>{t("unscheduled")} · {format(unscheduled)}</small></div>
      <div>{t("plannedValue")}<strong>{format(atDate.planned)}</strong></div>
      <div>{t("earned")}<strong>{format(atDate.earned)}</strong></div>
      <div>{t("variance")}<strong className={variance<0?"tl-late":"tl-ok"}>{format(variance)}</strong></div>
    </div>
    {!tasks.some(t=>t.guids.length) ? <p>{t("noLinks")}</p> : <>
      <div className="row wrap tl-legend"><span><i/>{t("forecast")}</span><span><i className="tl-green"/>{t("earnedSum")}</span></div>
      <div className="tl-graph">
        <div className="tl-y">{[1,.75,.5,.25,0].map(f=><span key={f}>{format(Math.round(scheduled*f))}</span>)}</div>
        <div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={t("money")}>
            {[0,25,50,75,100].map(y=><line key={y} x1="0" x2="100" y1={y} y2={y} stroke="var(--border)"/>)}
            <line x1={x(asOf)} x2={x(asOf)} y1="0" y2="100" stroke="var(--muted)" strokeDasharray="4,3"/>
            <polyline points={path("planned")} stroke="var(--primary)"/>
            <polyline points={path("earned")} stroke="var(--ok)"/>
          </svg>
          <div className="row small muted">{dmy(first)}<span className="spacer"/>{dmy(last)}</div>
        </div>
      </div>
      <div className="small muted">{t("cashHint")}</div>
      <div className="tl-scroll">
        <table><thead><tr>{(["period","flow","forecast","earnedSum","variance"] as const).map(k=><th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{points.slice(1).map((p,i)=><tr key={p.date} className={p.date===asOf?"tl-at":""}>
            <td>{dmy(p.date)}</td><td>{format(p.planned-points[i].planned)}</td><td>{format(p.planned)}</td><td>{format(p.earned)}</td>
            <td>{format(p.earned===null?null:p.earned-p.planned)}</td>
          </tr>)}</tbody></table>
      </div>
    </>}
  </section>;
}
