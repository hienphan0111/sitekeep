import {useMemo,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {supplyTotals,type SupplyCommand,type SupplyIssue,type SupplyView,type SupplyWarning} from "@sitekeep/shared";
import {ApiError,get,post} from "../../shared/api/client";
import {useLoad} from "../../app/context/project";
import {Grid,Pager} from "./Controls";
import {tr,costLabel} from "./labels";
import {money,norm,value} from "./calculate";
import {SupplyOrders} from "./SupplyOrders";
import {SupplyStock} from "./SupplyStock";
import {SupplyPayments} from "./SupplyPayments";
import {SupplyReport} from "./SupplyReport";
import {supplyMetrics,supplyToday} from "./supply-dashboard";
import type {SupplyTools} from "./supply-tools";
import "./field.css";
import "./supply.css";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"supply"});
const tabs=["dashboard","request","order","stockTab","payment"] as const;
const amount=(n:number|null)=>n===null?"—":money(n)+" đ";

export function SupplyPage({id}:{id:string}){
  const {t}=useLabels();
  const [params,set]=useSearchParams();
  const [notice,say]=useState("");
  const area=tabs.find(k=>k===params.get("panel"))??"dashboard";
  const endpoint="/projects/"+id+"/estimates/supply";
  const {data:view,error,setData,reload}=useLoad(async()=>{
    try{return await get<SupplyView>(endpoint);}
    catch(e){
      if(e instanceof ApiError&&e.status===403)throw Error(tr("accessRequired"));
      throw e;
    }
  },[endpoint]);
  const totals=useMemo(()=>view?supplyTotals(view):null,[view]);
  const reset=()=>{say("");setData(null);reload();};
  if(error)return <div className="ce-warning" role="alert">{error} <button onClick={reset}>{tr("retry")}</button></div>;
  if(!view||!totals)return <p role="status">{tr("loading")}</p>;
  const {revision,bookRevision}=view;
  const issue=(code:SupplyIssue)=>t(code),warning=(code:SupplyWarning)=>t(code);
  async function send(cmd:SupplyCommand){
    try{
      const next=await post<SupplyView>(endpoint,{...cmd,revision,bookRevision});
      setData(next);say(t("saved")+" · "+t("revision")+" "+next.revision);
    }catch(e){
      if(e instanceof ApiError){
        if(e.status===409&&(e.body as {error?:string})?.error!=="preparing")throw Error(t("stale"));
        if(e.status===403||e.status===404)throw Error(t("access"));
        const code=(e.body as {details?:{issue?:SupplyIssue}})?.details?.issue;
        if(code)throw Error(issue(code));
      }
      throw e;
    }
  }
  const tools={id,view,totals,issue,warning,send};
  const day=supplyToday();
  const m=supplyMetrics(totals,day);
  return <div className="ce-field sp-board" data-testid="supply-page">
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("title")}</h2>
        <button type="button" onClick={reset} className="small">{tr("refresh")}</button>
        <SupplyReport tools={tools} day={day}/>
      </div>
      <div className="fe-nav" role="group" aria-label={t("title")}>
        {tabs.map(key=><button type="button" key={key} aria-pressed={area===key} data-testid={"supply-tab-"+key}
          onClick={()=>{say("");set({panel:key});}}>{t(key)}</button>)}
      </div>
      <div className="row wrap ce-tools small muted">
        <span className="spacer">{t("estimate")} {bookRevision} · {t("revision")} {revision}</span>
        <span role="status">{notice}</span>
      </div>
    </section>
    <div className="ce-stats">
      <div><span>{t("budget")}</span><strong data-testid="sp-budget">{amount(totals.budget)}</strong>
        <small>{t("alerts")} · {m.alerts}</small></div>
      <div><span>{t("committed")}</span><strong data-testid="sp-committed">{amount(totals.committed)}</strong>
        <small className={(m.variance??0)>0?"ce-warn":""}>{t("variance")} · {(m.variance??0)>0?"+":""}{amount(m.variance)}</small></div>
      <div><span>{t("paid")}</span><strong data-testid="sp-paid">{amount(totals.paid)}</strong>
        <small>{t("countOrders")} · {totals.orders.length}</small></div>
      <div><span>{t("due")}</span><strong data-testid="sp-due">{amount(m.due)}</strong>
        <small>{t("open")} · {m.open} · {t("late")} · {m.late}</small></div>
    </div>
    {area==="dashboard"?<Overview tools={tools} metrics={m}/>:area==="payment"?<SupplyPayments tools={tools}/>:
      area==="stockTab"?<SupplyStock tools={tools}/>:<SupplyOrders key={area} tools={tools} mode={area}/>}
  </div>;
}

function Overview({tools,metrics}:{tools:SupplyTools;metrics:ReturnType<typeof supplyMetrics>}){
  const {t}=useLabels();
  const [query,search]=useState(""),[only,alerts]=useState(false),[page,go]=useState(0);
  const [byCost,showCost]=useState(false);
  const [vendors,browse]=useState(0);
  const {id,totals,warning}=tools;
  const rows=totals.items.filter(i=>(!only||i.warnings.length)&&norm([i.input.code,i.input.name,i.input.unit].join(" ")).includes(norm(query)));
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/30)-1));
  const quantities=["planned","requested","ordered","received","issued","stock"] as const;
  const costs=["rate","budget","committed","paid","due"] as const;
  const measures=byCost?costs:quantities;
  const party=["count","open","late","committed","paid","due"] as const;
  return <>
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <h3 className="spacer">{t("byItem")} · {rows.length}</h3>
        <Link className="btn small" to={"/projects/"+id+"/bim5d/resources"}>{tr("resources")}</Link>
        <Link className="btn small" to={"/projects/"+id+"/bim5d/suppliers"}>{costLabel("vendors")}</Link>
      </div>
      <p className="muted">{t("basis")}</p>
      {totals.budget===null&&<p role="status" className="ce-warning">{t("partial")}</p>}
      {!totals.items.length?<p className="ce-tip">{t("empty")}</p>:<>
        <div className="row wrap ce-tools">
          <div className="sp-switch" role="group" aria-label={t("byItem")}>
            {(["items","costs"] as const).map(k=><button type="button" key={k} data-testid={"sp-"+k}
              aria-pressed={byCost===(k==="costs")} onClick={()=>showCost(k==="costs")}>{t(k)}</button>)}
          </div>
          <input type="search" data-testid="sp-search" aria-label={tr("filterNameCode")} placeholder={tr("filterNameCode")}
            value={query} onChange={e=>{search(e.target.value);go(0);}}/>
          <label className="ce-check"><input type="checkbox" data-testid="sp-alerts" checked={only}
            onChange={e=>{alerts(e.target.checked);go(0);}}/>{t("onlyAlerts")}</label>
        </div>
        {!rows.length?<p>{tr("noMatches")}</p>:<Grid label={t("byItem")} headers={[t("item"),t("alertsLabel"),...measures.map(k=>t(k))]}>
          {rows.slice(current*30,current*30+30).map(i=><tr key={i.input.id} data-testid="sp-item">
            <td className="ce-text"><b>{i.input.code} · {i.input.name}</b><div className="muted">{i.input.unit}</div></td>
            <td className="sp-flags">{i.warnings.length?i.warnings.map(k=><span className="ce-warn" key={k}>{warning(k)}</span>):"—"}</td>
            {measures.map(k=><td key={k} className="ce-number">{k==="due"?money(i.committed-i.paid):
              k==="budget"||k==="paid"||k==="committed"?money(i[k]):value(i[k])}</td>)}
          </tr>)}
        </Grid>}
        <Pager page={current} set={go} total={rows.length}/>
      </>}
    </section>
    {!!metrics.vendors.length&&<section className="card ce-panel">
      <h3>{t("byParty")}</h3>
      <Grid label={t("byParty")} headers={[t("supplier"),t("countOrders"),t("open"),t("late"),t("committed"),t("paid"),t("due")]}>
        {metrics.vendors.slice(vendors*30,vendors*30+30).map(r=><tr key={r.supplier} data-testid="sp-vendor">
          <td className="ce-text">{r.supplier}</td>
          {party.map(k=><td key={k} className={"ce-number"+(k==="late"&&r.late?" ce-warn":"")}>{money(r[k])}</td>)}</tr>)}
      </Grid>
      <Pager page={vendors} set={browse} total={metrics.vendors.length}/>
    </section>}
  </>;
}
