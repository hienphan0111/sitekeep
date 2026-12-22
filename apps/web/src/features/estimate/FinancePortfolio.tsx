import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {Link} from "react-router-dom";
import type {PortfolioRow} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {ApiError,get} from "../../shared/api/client";
import {formatDay,formatNumber} from "../../shared/lib/format";
import {Report} from "../nni/ReportActions";
import {Grid,Pager} from "./Controls";
import {norm} from "./calculate";
import {costLabel,tr} from "./labels";
import {filterContracts,issues,portfolio,portfolioIssues,type Portfolio,type PortfolioFilter} from "./finance-portfolio";
import {portfolioReport} from "./finance-portfolio-report";
import "./finance-portfolio.css";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"financePortfolio"});
const amounts=["budget","revised","certified","cashPaid","outstandingAdvance","retained","due"] as const;
const pageSize=30;
const amount=(n:number|null)=>n===null?"—":formatNumber(n);

export function FinancePortfolio({id}:{id:string}){
  const {t}=useLabels();
  const {t:field}=useTranslation("coordination",{keyPrefix:"execution"});
  const {data,error,reload,setData}=useLoad(async()=>{
    try{
      return await get<PortfolioRow[]>("/projects/"+id+"/estimates/portfolio");
    }catch(e){
      if(e instanceof ApiError&&e.status===403)throw Error(tr("accessRequired"));
      throw e;
    }
  },[id]);
  const [chosen,choose]=useState(new Set<string>());
  const toggle=(contract:string)=>choose(old=>{
    const next=new Set(old);
    if(!next.delete(contract))next.add(contract);
    return next;
  });
  return <div className="fp-board" data-testid="finance-portfolio">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("title")} · VND</h2>
      <Link className="btn small" to={"/projects/"+id+"/bim5d/ledger"}>{costLabel("ledger")}</Link>
      <button className="small" type="button" disabled={!data&&!error}
        onClick={()=>{setData(null);reload();}}>{tr("refresh")}</button>
    </div>
    {error?<p role="alert" className="ce-warning">{error}</p>:!data?<p role="status">{tr("loading")}</p>:
      !data.length?<p className="ce-tip">{field("noContract")}</p>:
        <Dashboard id={id} rows={data} chosen={chosen} toggle={toggle} clear={()=>choose(new Set())}/>}
  </div>;
}

type DashboardProps={id:string;rows:PortfolioRow[];chosen:Set<string>;toggle:(contract:string)=>void;clear:()=>void};
function Dashboard({id,rows,chosen,toggle,clear}:DashboardProps){
  const {t}=useLabels();
  const [filters,setFilters]=useState<PortfolioFilter>({});
  const [page,go]=useState(0);
  const filter=(f:PortfolioFilter)=>{setFilters(f);go(0);};
  const p=useMemo(()=>portfolio(rows,chosen),[rows,chosen]);
  const visible=filterContracts(rows,chosen,filters);
  const hidden=p.selected.length-visible.filter(r=>chosen.has(r.id)).length;
  const current=Math.min(page,Math.max(0,Math.ceil(visible.length/pageSize)-1));
  const parties=useMemo(()=>Array.from(new Map(rows.map(r=>[norm(r.party),r.party.trim()]))),[rows]);
  const report=useMemo(()=>portfolioReport(p,k=>t(k)),[p,t]);
  const selection=t("selected")+" · "+p.selected.length+" / "+rows.length;
  return <>
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <strong className="spacer" role="status">{selection}</strong>
        {report&&<div className="row wrap ce-tools" data-testid="portfolio-report">
          <Report wide compact {...report} info={selection+" · VND · "+t("cashHint")}/>
        </div>}
        <button type="button" className="small" disabled={!p.selected.length}
          onClick={()=>{clear();filter({...filters,selectedOnly:false});}}>{t("clear")}</button>
      </div>
      <p className="muted">{t("instruction")}</p>
      {p.unsafe?<p className="ce-warning" role="alert">{t("unsafe")}</p>:<Summary data={p}/>}
      {issues.some(k=>p.warnings[k]>0)&&<div className="ce-warning" role="status" data-testid="portfolio-warnings">
        <div className="row wrap ce-tools">{issues.map(k=>p.warnings[k]>0&&
          <b key={k}>{t(k)} · {p.warnings[k]}</b>)}</div>
        {p.warnings.sameTender>0&&<p>{t("reviewTender")}</p>}
        {p.warnings.missingBudget>0&&<p>{t("incomplete")}</p>}
      </div>}
    </section>
    <section className="card ce-panel">
      <h3>{t("contracts")} · {visible.length}</h3>
      <div className="row wrap ce-tools">
        <input type="search" data-testid="portfolio-search" aria-label={t("search")} placeholder={t("search")}
          value={filters.query??""} onChange={e=>filter({...filters,query:e.target.value})}/>
        <select aria-label={t("party")} data-testid="portfolio-party"
          value={filters.party===undefined?"":"="+filters.party} onChange={e=>
            filter({...filters,party:e.target.value?e.target.value.slice(1):undefined})}>
          <option value="">{t("all")}</option>
          {parties.map(([key,name])=><option key={key} value={"="+key}>{name||t("missingParty")}</option>)}
        </select>
        <label className="ce-check"><input type="checkbox" checked={!!filters.selectedOnly}
          onChange={e=>filter({...filters,selectedOnly:e.target.checked})}/>{t("selectedOnly")}</label>
        <button type="button" className="small" onClick={()=>filter({})}>{t("reset")}</button>
      </div>
      <p className="small muted" role="status">{hidden>0&&<strong className="ce-warn">{t("hidden")} · {hidden} — </strong>}{t("scope")}</p>
      {!visible.length?<p className="ce-tip">{t("empty")}</p>:
        <Grid label={t("contracts")} headers={[t("include"),t("contract")+" · "+t("party"),...amounts.map(k=>t(k))]}>
          {visible.slice(current*pageSize,(current+1)*pageSize).map(r=>{
            const selected=chosen.has(r.id);
            const flags=portfolioIssues(r,p.sharedTenders).filter(k=>selected||k!=="sameTender");
            const title="#"+r.number+" · "+r.title;
            return <tr key={r.id} className={selected?"fp-selected":undefined}>
              <td><input type="checkbox" aria-label={t("include")+" "+title} checked={selected}
                data-testid={"portfolio-contract-"+r.id} onChange={()=>toggle(r.id)}/></td>
              <td className="ce-text">
                <Link to={"/projects/"+id+"/bim5d/field?contract="+encodeURIComponent(r.id)}
                  data-testid={"portfolio-detail-"+r.id}>{title}</Link>
                <small className="muted">{[r.party.trim(),formatDay(r.date)].filter(Boolean).join(" · ")}</small>
                {!!flags.length&&<small className="ce-warn">{flags.map(k=>t(k)).join(" · ")}</small>}
              </td>
              {amounts.map(k=><td key={k} className={"ce-number"+(k==="budget"&&flags.includes("overBudget")?" ce-warn":"")}>
                {amount(r[k])}</td>)}
            </tr>;
          })}
        </Grid>}
      <Pager total={visible.length} page={current} size={pageSize} set={go}/>
    </section>
    {report&&<section className="card ce-panel">
      <h3>{t("byParty")}</h3>
      <Grid headers={[t("party"),t("count"),...amounts.map(k=>t(k))]} label={t("byParty")}>
        {p.parties.map(r=><tr key={r.name}>
          <td className="ce-text">{r.name||t("missingParty")}</td><td className="ce-number">{r.count}</td>
          {amounts.map(k=><td className="ce-number" key={k}>{amount(r[k])}</td>)}
        </tr>)}
      </Grid>
    </section>}
  </>;
}

function Summary({data:{total,selected}}:{data:Portfolio}){
  const {t}=useLabels();
  const cards=[["revised","budget"],["certified","paid"],["cashPaid","outstandingAdvance"],["due","retained"]] as const;
  const show=(key:typeof cards[number][number])=>selected.length?amount(total[key]):"—";
  return <>
    <div className="ce-stats">
      {cards.map(([main,detail])=><div key={main}>
        <span>{t(main)}</span><strong data-testid={main==="revised"?"portfolio-total":"portfolio-"+main}>{show(main)}</strong>
        <small>{t(detail)} · {show(detail)}</small>
      </div>)}
    </div>
    <p className="small muted">{t("cashHint")}</p>
  </>;
}
