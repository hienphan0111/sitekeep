import {useEffect,useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {Link} from "react-router-dom";
import {fieldFinance} from "@sitekeep/shared";
import type {BoqReport,ExecutionView} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {ApiError,get} from "../../shared/api/client";
import {formatDay,formatNumber,formatPercent} from "../../shared/lib/format";
import {groupModels,reportUrl} from "../coordination/boq-report";
import type {Plan} from "../timeline/timeline";
import {Grid,Pager} from "./Controls";
import {budgetStatus,contractHistory,planStatus,indexPending,whenIndexed} from "./field-dashboard";
import "./field-dashboard.css";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"fieldDashboard"});
type Props={id:string;view:ExecutionView};
type ViewProps=Pick<Props,"view">;
const signed=(n:number)=>formatNumber(n,{signDisplay:"exceptZero"});
const scale=(n:number,total:number)=>100*Math.min(1,Math.max(0,n/Math.max(total,1)))+"%";

export function FieldDashboard({id,view}:Props){
  const {t}=useLabels();
  const finance=fieldFinance(view);
  const budget=budgetStatus(view.budget,view.revised);
  const over=budget!==null&&budget.balance<0;
  return <div className="fd-board" data-testid="field-dashboard">
    <section className="fd-panel">
      <h3>{t("title")} · VND</h3>
      <div className="ce-stats">
        <div><span>{t("original")}</span><strong>{formatNumber(view.contract.total)}</strong>
          <small>#{view.contract.number} · {formatDay(view.contract.content.date)}</small></div>
        <div><span>{t("adjusted")}</span><strong data-testid="field-revised">{formatNumber(view.revised)}</strong>
          <small>{t("changes")} · {signed(view.revised-view.contract.total)}</small></div>
        <div><span>{t("certified")}</span><strong data-testid="field-certified">{formatNumber(view.certified)}</strong>
          <small>{t("pending")} · {formatNumber(view.revised-view.certified)}</small></div>
        <div><span>{t("paid")}</span><strong data-testid="field-paid">{formatNumber(finance.cashPaid)}</strong>
          <small>{t("due")} · {formatNumber(finance.due)}</small></div>
      </div>
      <div className={over?"ce-warning":"ce-tip"} data-testid="field-budget">
        {budget&&view.budget!==null ? <>
          <div className="row wrap">
            <b className="spacer">{t("budget")} · {formatNumber(view.budget)}</b>
            <strong>{t(over?"over":"left")} · {formatNumber(Math.abs(budget.balance))}</strong>
          </div>
          <div className="fd-track" aria-hidden="true">
            <i className={over?"fd-over":"fd-revised"} style={{width:scale(view.revised,view.budget)}}/>
          </div>
          <small>{t("allocated")} · {formatNumber(view.revised)} {budget.ratio!==null&&" · "+formatPercent(budget.ratio,1)}</small>
        </>:t("noBudget")}
      </div>
    </section>
    <Compare key={view.contract.id} id={id} view={view}/>
    <Monthly key={view.contract.id+":"+view.revision} view={view}/>
  </div>;
}

const measures=["revised","certified","paid"] as const;
function Monthly({view}:ViewProps){
  const {t}=useLabels();
  const history=useMemo(()=>contractHistory(view),[view]);
  const [page,go]=useState(0);
  const months=history?.months??[];
  const labels={revised:t("adjusted"),certified:t("certified"),paid:t("paid")};
  const size=12;
  const end=months.length-page*size;
  const visible=months.slice(Math.max(0,end-size),end);
  const max=visible.reduce((n,row)=>Math.max(n,row.revised,row.certified,row.paid),1);
  return <section className="fd-panel" data-testid="field-monthly">
    <h3>{t("monthly")} · VND</h3>
    {!history?<p className="ce-warning">{t("missingValue")}</p>:!months.length?<p className="muted">{t("noEntries")}</p>:<>
      <p className="muted">{t("monthsHint")}</p>
      <div className="row wrap fd-legend">
        <b>{t("cumulative")}</b>
        {measures.map(k=><span key={k}><i className={"fd-"+k}/>{labels[k]}</span>)}
      </div>
      <div className="fd-chart" role="group" aria-label={t("chart")}>
        {visible.map(row=><div className="fd-month" key={row.month}>
          <strong>{row.month}</strong>
          <div className="fd-bars">{measures.map(k=>
            <div key={k}>
              <span className="fd-track" aria-hidden="true"><i className={"fd-"+k} style={{width:scale(row[k],max)}}/></span>
              <span><span className="fd-sr">{labels[k]} </span>{formatNumber(row[k])}</span>
            </div>)}</div>
        </div>)}
      </div>
      <Pager page={page} set={go} total={months.length} size={size}/>
      <details>
        <summary>{t("table")}</summary>
        <Grid label={t("monthly")} headers={[t("month"),t("variation"),t("claim"),t("payment"),labels.revised,
          t("cumulative")+" · "+labels.certified,t("cumulative")+" · "+labels.paid]}>
          {visible.map(row=><tr key={row.month}>
            <td>{row.month}</td><td className="ce-number">{signed(row.change)}</td>
            {(["claim","payment",...measures] as const).map(k=><td key={k} className="ce-number">{formatNumber(row[k])}</td>)}
          </tr>)}
        </Grid>
      </details>
    </>}
  </section>;
}

function Compare({id,view}:Props){
  const {t}=useLabels();
  const {data,error,reload}=useLoad(()=>api.modelVersions(id),[id]);
  const versions=useMemo(()=>groupModels(data??[]).flat(),[data]);
  const [selected,pick]=useState("");
  const version=versions.find(v=>v.id===selected);
  const [tick,bump]=useState(0);
  return <section className="fd-panel">
    <div className="row wrap">
      <h3 className="spacer">{t("comparison")}</h3>
      <button className="small" type="button" onClick={()=>{reload();bump(n=>n+1);}}>{t("refresh")}</button>
    </div>
    {error?<p role="alert" className="ce-warning">{error}</p>:!data?<p role="status">{t("loading")}</p>:
      !versions.length?<p className="muted">{t("empty")}</p>:<>
        <label>{t("version")}
          <select data-testid="field-version" value={version?.id??""} onChange={e=>pick(e.target.value)}>
            <option value="">{t("choose")}</option>
            {versions.map(v=><option value={v.id} key={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
          </select>
        </label>
        {!version?<p className="small muted">{t("selection")}</p>:
          <Snapshot key={version.id+":"+tick} id={id} view={view} version={version.id}/>}
      </>}
  </section>;
}

export async function readModel(id:string,version:string,signal:AbortSignal){
  const path="/projects/"+id;
  const plan=await get<Plan>(path+"/timeline/"+version,{signal});
  let report:BoqReport|null=null;
  let issue:"noRates"|"noReport"|null=null;
  if(plan.tasks.some(task=>task.guids.length)){
    try{
      const result=await get<BoqReport>(path+"/boq/report?to="+version,{signal});
      if(result.to.id===version)report=result;
      else issue="noReport";
    }catch(e){
      if(indexPending(e)||signal.aborted)throw e;
      issue=e instanceof ApiError&&e.status===403?"noRates":"noReport";
    }
  }
  return {plan,report,issue,summary:planStatus(plan,report?.after??null)};
}

function Snapshot({id,view,version}:Props&{version:string}){
  const {t}=useLabels();
  const [data,setData]=useState<Awaited<ReturnType<typeof readModel>>>();
  const [error,fail]=useState("");
  const [pending,mark]=useState(false);
  useEffect(()=>{
    const ac=new AbortController();
    const {signal}=ac;
    let timer:number|undefined;
    const pause=(ms:number)=>new Promise<void>(resolve=>{
      mark(true);
      timer=window.setTimeout(resolve,ms);
    });
    void whenIndexed(()=>readModel(id,version,signal),signal,pause).then(result=>{
      if(!signal.aborted)setData(result);
    },e=>{
      if(!signal.aborted)fail(e instanceof ApiError&&e.status===403?t("denied"):indexPending(e)?t("indexing"):(e as Error).message);
    });
    return ()=>{ac.abort();window.clearTimeout(timer);};
  },[id,version,t]);
  const summary=data?.summary;
  const snapshot=summary&&contractHistory(view,summary.asOf);
  const valuation=summary?.valuation;
  return <div className="fd-snapshot" data-testid="field-plan">
    <div className="row wrap">
      <span className="muted spacer">{summary&&data&&<>
        {t("cutoff")} · {formatDay(summary.asOf)} · {t("planRevision")} #{data.plan.revision}
        {data.report&&" · "+t("boqRevision")+" #"+data.report.revision}
      </>}</span>
      <Link className="btn small" to={"/projects/"+id+"/bim4d?version="+version}>{t("timeline")} ↗</Link>
      {data?.report&&<Link className="btn small" to={reportUrl(id,version)}>{t("boq")} ↗</Link>}
    </div>
    {error?<p role="alert" className="ce-warning">{error}</p>:!data?<p role="status">{t(pending?"preparing":"loading")}</p>:
      !summary?<p className="muted">{t(data.plan.tasks.length?"stale":"noPlan")}</p>:<>
        <div className="row wrap fd-activity">
          <span>{t("tasks")} · <b>{summary.done}/{summary.total}</b></span>
          <span className={summary.late?"ce-warn":""}>{t("late")} · <b>{summary.late}</b></span>
          <span>{t("linked")} · <b>{summary.linked}/{data.plan.elements.length}</b></span>
        </div>
        <div className="fd-pair">
          <div>
            <h4>{t("scheduled")} · {valuation&&formatNumber(valuation.scheduled)} VND</h4>
            {valuation?<dl data-testid="field-valuation">
              <dt>{t("planned")}</dt><dd>{formatNumber(valuation.planned)}</dd>
              <dt>{t("earned")}</dt><dd>{formatNumber(valuation.earned)}</dd>
              <dt>{t("variance")}</dt><dd className={valuation.earned<valuation.planned?"ce-warn":""}>{signed(valuation.earned-valuation.planned)}</dd>
              <dt>{t("unscheduled")}</dt><dd>{formatNumber(valuation.unscheduled)}</dd>
            </dl>:<p className="muted">{t(data.issue??(summary.linked?"incomplete":"noLinks"))}</p>}
          </div>
          <div>
            <h4>{t("contractAt")} · VND</h4>
            {snapshot?<dl data-testid="field-asof">
              <dt>{t("adjusted")}</dt><dd>{formatNumber(snapshot.revised)}</dd>
              <dt>{t("certified")}</dt><dd>{formatNumber(snapshot.certified)}</dd>
              <dt>{t("paid")}</dt><dd>{formatNumber(snapshot.paid)}</dd>
              <dt>{t("due")}</dt><dd>{formatNumber(snapshot.due)}</dd>
            </dl>:<p className="muted">{t(summary.asOf<view.contract.content.date?"before":"missingValue")}</p>}
          </div>
        </div>
        <p className="small muted">{t("scope")}</p>
      </>}
  </div>;
}
