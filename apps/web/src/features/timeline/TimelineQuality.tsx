import {useEffect,useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {SiteView} from "@sitekeep/shared";
import {ApiError,get} from "../../shared/api/client";
import {siteByTask,type SavedPlan} from "./site-timeline";

type Props={id:string;version:string;plan:SavedPlan};

export function TimelineQuality({id,version,plan}:Props){
  const {t}=useTranslation("coordination",{keyPrefix:"siteTimeline"});
  const [entries,setEntries]=useState<SiteView["entries"]>();
  const [failed,setFailed]=useState(false);
  const [tick,refresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    get<SiteView>("/projects/"+id+"/site-quality",{signal}).then(data=>{
      if(!signal.aborted){setEntries(data.entries);setFailed(false);}
    }).catch(error=>{
      if(signal.aborted)return;
      setEntries(undefined);
      setFailed(!(error instanceof ApiError&&error.status===403));
    });
    return ()=>controller.abort();
  },[id,tick]);
  const result=useMemo(()=>entries&&siteByTask(entries,version,plan),[entries,version,plan]);
  const reload=<button type="button" className="small" onClick={()=>refresh(n=>n+1)}>{t("refresh")}</button>;
  if(failed)return <div className="row wrap small tl-warn" role="status">{t("failed")}{reload}</div>;
  if(!result?.groups.length)return null;
  const base="/projects/"+encodeURIComponent(id)+"/qa-qc?panel=";
  return <details className="card tl-quality" data-testid="timeline-qa">
    <summary data-testid="timeline-qa-summary">
      <strong>{t("title")}</strong>
      <span>{t("inspections")} · {result.inspections}</span>
      <span className={result.held?"tl-late":""}>{t("held")} · {result.held}</span>
      <span className={result.ncr?"tl-warn":""}>{t("ncr")} · {result.ncr}</span>
      {!!result.stale&&<span className="tl-warn">{t("stale")} · {result.stale}</span>}
    </summary>
    <div className="row wrap">
      <span className="muted spacer">{t("hint",{revision:plan.revision})}</span>
      <a data-testid="timeline-qa-dashboard" target="_blank" rel="noopener noreferrer"
        href={base+"dashboard&version="+encodeURIComponent(version)}>{t("dashboard")} ↗</a>
      {reload}
    </div>
    <ul aria-label={t("title")}>
      {result.groups.map(g=><li key={g.code} data-testid="timeline-qa-task">
        <strong>{g.code}{g.name&&" · "+g.name}</strong>
        <div>{g.records.map(r=><div key={r.id} className="row wrap">
          <a data-testid="timeline-qa-record" target="_blank" rel="noopener noreferrer"
            href={base+r.kind+"&record="+encodeURIComponent(r.id)}>{r.kind.toUpperCase()} · {r.code} ↗</a>
          <span data-testid={r.state==="held"?"timeline-qa-held":undefined}
            className={r.state==="held"?"tl-late":r.state==="accepted"?"tl-ok":""}>{t(r.state)}</span>
          {r.viaInspection&&<span className="muted">{t("via")}</span>}
          {r.problem&&<span className="tl-warn" data-testid="timeline-qa-stale">{t(r.problem,{revision:r.revision})}</span>}
        </div>)}</div>
      </li>)}
    </ul>
  </details>;
}
