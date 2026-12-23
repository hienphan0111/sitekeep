import {useState} from "react";
import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";
import type {SiteOverview} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {ApiError,get} from "../../shared/api/client";
import {formatDay} from "../../shared/lib/format";
import {today} from "./ncr-register";
import "./site-overview.css";

export function SiteOverviewPanel({id}:{id:string}){
  const {t}=useTranslation("coordination",{keyPrefix:"siteHome"});
  const {t:q}=useTranslation("coordination",{keyPrefix:"siteQuality"});
  const [limit,show]=useState(5);
  const base="/projects/"+id;
  const {data,error,reload,setData}=useLoad(async()=>{
    try{return await get<SiteOverview>(base+"/site-quality/overview");}
    catch(e){if(e instanceof ApiError&&e.status===403)return null;throw e;}
  },[id]);
  const refresh=<button type="button" className="small" onClick={()=>{setData(null);reload();}}>{t("refresh")}</button>;
  if(error)return <p role="alert" className="error">{t("error")} {refresh}</p>;
  if(!data||(!data.quality&&!data.cost))return null;
  const {quality,cost}=data;
  const day=today();
  const items=quality?.actions??[];
  const blocked=cost?.blocked??[];
  const holdCount=blocked.reduce((total,row)=>total+row.count,0);
  return <section data-testid="site-home" className="card site-home" aria-labelledby="site-home-title">
    <div className="row wrap">
      <h2 id="site-home-title">{t("title")}</h2>
      <span className="spacer"/>{refresh}
    </div>
    <div className="site-home-stats">
      {quality&&<>
        <Link to={base+"/qa-qc"}>{q("waiting")} <b>{quality.waiting}</b></Link>
        <Link to={base+"/qa-qc?panel=ncr"}>{q("open")} <b>{quality.open}</b></Link>
        <Link to={base+"/qa-qc"}>{q("accepted")} <b>{quality.accepted}</b></Link>
      </>}
      {cost&&<>
        <Link to={base+"/bim5d/portfolio"}>{t("contracts")} <b>{cost.contracts}</b></Link>
        <Link to={base+"/bim5d/field"}>{t("drafts")} <b>{cost.drafts}</b></Link>
        <Link to={base+"/bim5d/supply"}>{t("purchase")} <b>{cost.procurement}</b></Link>
      </>}
    </div>
    {!!blocked.length&&<div className="site-home-alert" data-testid="site-blocked">
      <strong>{t("blocked")} · {holdCount}</strong>
      <p>{t("resolve")}</p>
      <div className="row wrap">{blocked.map(row=><Link key={row.id} data-testid="site-contract"
        to={base+"/bim5d/field?contract="+row.id+"&panel=certificates"}>{t("contract")} #{row.number} ({row.count}) ↗</Link>)}</div>
    </div>}
    {items.length>0&&<>
      <h3>{t("actions")} · {items.length}</h3>
      {items.slice(0,limit).map(item=>
        <Link key={item.id} className="site-home-item" data-testid="site-action"
          to={base+"/qa-qc?panel="+item.kind+"&record="+item.id}>
          <span><b>{item.code}</b> · {item.title}</span>
          <span className={item.due&&item.due<day?"error":"muted"}>{q(`state_${item.status}` as const)}
            {item.due&&" · "+q("due")+" "+formatDay(item.due)}</span>
        </Link>)}
      {limit<items.length&&<button className="small" onClick={()=>show(limit+10)}>{t("more")}</button>}
    </>}
  </section>;
}
