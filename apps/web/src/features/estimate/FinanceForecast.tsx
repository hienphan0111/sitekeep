import {useEffect,useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {Link} from "react-router-dom";
import {fieldFinance,type ExecutionView} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {ApiError} from "../../shared/api/client";
import {formatDay,formatNumber} from "../../shared/lib/format";
import {groupModels,reportUrl} from "../coordination/boq-report";
import {Report} from "../nni/ReportActions";
import {validDate} from "../timeline/timeline";
import {Grid,Pager} from "./Controls";
import {readModel} from "./FieldDashboard";
import {indexPending,whenIndexed} from "./field-dashboard";
import {forecast,forecastBasis,maxLag,type BasisMode} from "./finance-forecast";
import "./field-dashboard.css";
import "./finance-forecast.css";

type Props={id:string;view:ExecutionView};
type Model=Awaited<ReturnType<typeof readModel>>;
const useLabels=()=>useTranslation("coordination",{keyPrefix:"financeForecast"});
const useCommon=()=>useTranslation("coordination",{keyPrefix:"fieldDashboard"});

export function FinanceForecast({id,view}:Props){
  const {t}=useLabels();
  const {t:f}=useCommon();
  const {data,error,reload,setData}=useLoad(()=>api.modelVersions(id),[id]);
  const versions=useMemo(()=>groupModels(data??[]).flat(),[data]);
  const [selected,pick]=useState("");
  const version=versions.find(v=>v.id===selected);
  return <section className="fd-board ff-board" data-testid="finance-forecast">
    <div className="fd-panel">
      <div className="row wrap">
        <h3 className="spacer">{t("title")} · VND</h3>
        <button className="small" type="button" onClick={()=>{setData(null);reload();}}>{t("reload")}</button>
      </div>
      <p className="muted">{t("scope")}</p>
      {error?<p role="alert" className="ce-warning">{error}</p>:!data?<p role="status">{f("loading")}</p>:
        !versions.length?<p className="muted">{f("empty")}</p>:
        <label>{t("version")}
          <select data-testid="forecast-version" value={version?.id??""} onChange={e=>pick(e.target.value)}>
            <option value="">{f("choose")}</option>
            {versions.map(v=><option value={v.id} key={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
          </select>
        </label>}
    </div>
    {!error&&version&&<Schedule key={view.contract.id+":"+version.id} id={id} view={view}
      version={version.id} name={`V${version.version} · ${version.fileName} · ${version.folderPath}`}/>}
  </section>;
}

function Schedule({id,view,version,name}:Props&{version:string;name:string}){
  const {t:f}=useCommon();
  const {t}=useLabels();
  const [model,setModel]=useState<Model>();
  const [state,mark]=useState<"loading"|"preparing"|"denied"|"indexing"|"loadError">("loading");
  useEffect(()=>{
    const ac=new AbortController();
    const {signal}=ac;
    const pause=(ms:number)=>new Promise<void>(resolve=>{
      mark("preparing");
      const stop=()=>{window.clearTimeout(timer);resolve();};
      const timer=window.setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},ms);
      signal.addEventListener("abort",stop,{once:true});
    });
    void whenIndexed(()=>readModel(id,version,signal),signal,pause).then(data=>{
      if(!signal.aborted)setModel(data);
    },e=>{
      if(!signal.aborted)mark(e instanceof ApiError&&e.status===403?"denied":indexPending(e)?"indexing":"loadError");
    });
    return ()=>ac.abort();
  },[id,version]);
  const pending=state==="preparing"||state==="loading";
  if(!model)return <p role={pending?"status":"alert"} className={pending?"muted":"ce-warning"}>{state==="loadError"?t("loadError"):f(state)}</p>;
  return <Scenario id={id} view={view} model={model} name={name} version={version}/>;
}

type ScenarioProps=Props&{model:Model;name:string;version:string};
function Scenario({id,view,model,name,version}:ScenarioProps){
  const {t}=useLabels();
  const {t:f}=useCommon();
  const {plan,report}=model;
  const [mode,choose]=useState<BasisMode>("boq");
  const [days,shift]=useState("30");
  const lag=days===""?NaN:Number(days);
  const balances=useMemo(()=>({revised:view.revised,certified:view.certified,...fieldFinance(view)}),[view]);
  const basis=useMemo(()=>forecastBasis(plan,report?.after??null,mode),[plan,report,mode]);
  const result=useMemo(()=>forecast(basis,balances,lag),[basis,balances,lag]);
  const cutoff=plan.asOf&&validDate(plan.asOf)?plan.asOf:null;
  const revisions=[
    f("cutoff")+" · "+(cutoff?formatDay(cutoff):"—"),f("planRevision")+" #"+plan.revision,
    mode==="boq"&&report&&f("boqRevision")+" #"+report.revision,t("ledger")+" #"+view.revision
  ].filter(Boolean).join(" · ");
  const warning=basis.issue==="noBoq"&&model.issue?f(model.issue):
    basis.issue==="stale"||basis.issue==="noPlan"?f(basis.issue):basis.issue?t(basis.issue):"";
  const later=(entry:{status:string;date:string})=>entry.status==="approved"&&entry.date>cutoff!;
  const mismatch=cutoff&&(view.contract.content.date>cutoff||view.entries.some(later)||view.finance?.some(later));
  const weighting=t(mode==="boq"?"weightBoq":"weightEqual");
  const assumptions=[t("scope"),weighting,t("timing"),t("offset"),t("unscheduled"),result?.excess?t("credit"):"",
    warning,mismatch?t("mismatch"):""].filter(Boolean);
  return <>
    <div className="fd-panel">
      <div className="row wrap">
        <span className="muted spacer">{revisions}</span>
        <Link className="btn small" to={"/projects/"+id+"/bim4d?version="+version}>{f("timeline")} ↗</Link>
        {report&&<Link className="btn small" to={reportUrl(id,version)}>{f("boq")} ↗</Link>}
      </div>
      <div className="ff-inputs">
        <label>{t("basis")}
          <select data-testid="forecast-basis" value={mode} onChange={e=>choose(e.target.value as BasisMode)}>
            <option value="boq">{t("boq")}</option>
            <option value="equal">{t("equal")}</option>
          </select>
        </label>
        <label>{t("lag")}
          <input required type="number" min={0} max={maxLag} step={1} value={days} data-testid="forecast-lag"
            onChange={e=>shift(e.target.value)} aria-invalid={!result}/>
        </label>
      </div>
      <p>{weighting}</p>
      <p className="muted">{t("timing")} {t("offset")}</p>
      {warning&&<p className="ce-warning" role="status">{warning} {basis.issue==="noBoq"||basis.issue==="noLink"?t("fallback"):""}</p>}
      {mismatch&&<p className="ce-warning">{t("mismatch")}</p>}
      {!result&&<p role="alert" className="ce-warning">{t("badLag",{max:maxLag})}</p>}
    </div>
    {result&&<Results key={mode+":"+lag+":"+view.revision} view={view} data={result}
      info={[name,revisions,t(mode),t("lag")+" · "+lag].join("\n")}
      assumptions={assumptions} balances={balances} late={basis.late} open={basis.open}/>}
  </>;
}

type ResultProps={view:ExecutionView;data:NonNullable<ReturnType<typeof forecast>>;balances:ReturnType<typeof fieldFinance>;
  info:string;assumptions:string[];late:number;open:number};
function Results({view,data,balances,info,assumptions,late,open}:ResultProps){
  const {t}=useLabels();
  const {t:f}=useCommon();
  const [page,go]=useState(0);
  const size=12;
  const {months,overdue,unknown}=data;
  const visible=months.slice(page*size,(page+1)*size);
  const peak=months.reduce((n,row)=>Math.max(n,row.net),1);
  const headers=[t("month"),t("gross"),t("recovery"),t("net"),f("cumulative")];
  const details:[string,number][]=[
    [t("overdue"),overdue.net],[t("unknown"),unknown.net],[f("due"),balances.due],
    [t("retained"),balances.retained],[t("excess"),-data.excess],[t("undated"),data.undated]
  ];
  const figures:[string,number][]=[
    [f("adjusted"),view.revised],[f("certified"),view.certified],[f("pending"),data.gross],
    [t("advance"),balances.outstandingAdvance],[t("recovery"),data.recovery],[t("scheduled"),data.scheduled],
    ...details,[t("total"),data.total]
  ];
  const area=t("breakdown");
  return <div className="fd-panel" data-testid="forecast-summary">
    <div className="row wrap">
      <h3 className="spacer">{t("result")} · VND</h3>
      <Report compact paperClassName="ff-report" printNumber={n=>formatNumber(n)} title={t("title")+" · #"+view.contract.number+" · "+view.contract.title}
        info={info} headers={[t("measure"),"VND"]} rows={figures}
        sections={()=>[
          {title:t("monthly"),headers,rows:months.map(m=>[m.month,m.gross,m.recovery,m.net,m.cumulative])},
          {title:area,headers:[t("measure"),...headers.slice(1,4)],rows:[
            [t("overdue"),overdue.gross,overdue.recovery,overdue.net],
            [t("unknown"),unknown.gross,unknown.recovery,unknown.net]]},
          {title:t("assumptions"),headers:["#",t("assumptions")],widths:[8,92],rows:assumptions.map((a,i)=>[i+1,a])}
        ]}/>
    </div>
    <div className="ce-stats" aria-live="polite">
      <div><span>{f("pending")}</span><strong>{formatNumber(data.gross)}</strong>
        <small>{t("advance")} · {formatNumber(balances.outstandingAdvance)}</small></div>
      <div><span>{t("scheduled")}</span><strong>{formatNumber(data.scheduled)}</strong>
        <small>{t("months")} · {months.length}</small></div>
      <div><span>{t("undated")}</span><strong>{formatNumber(data.undated)}</strong>
        <small>{t("late")} · {open?late+"/"+open:"—"}</small></div>
      <div><span>{t("total")}</span><strong data-testid="forecast-total">{formatNumber(data.total)}</strong>
        <small>{t("sum")}</small></div>
    </div>
    {data.excess>0&&<p role="status" className="ce-warning">{t("credit")}</p>}
    <div className="fd-pair">
      <div>
        <h4>{t("undated")}</h4>
        <dl data-testid="forecast-undated">{details.map(([key,value])=>
          <div key={key}><dt>{key}</dt><dd>{formatNumber(value)}</dd></div>)}</dl>
      </div>
      <div>
        <h4>{area}</h4>
        <Grid label={area} headers={[t("measure"),...headers.slice(1,4)]}>
          {[overdue,unknown].map((row,i)=><tr key={i}>
            <td>{i?t("unknown"):t("overdue")}</td>
            {[row.gross,row.recovery,row.net].map((n,j)=><td key={j} className="ce-number">{formatNumber(n)}</td>)}
          </tr>)}
        </Grid>
        <p className="small muted">{t("unscheduled")}</p>
      </div>
    </div>
    <h4>{t("monthly")}</h4>
    {!months.length?<p className="muted">{t("empty")}</p>:<>
      <p className="small muted">{t("scale")}</p>
      <Grid label={t("monthly")} headers={headers}>
        {visible.map(row=><tr data-testid="forecast-month" key={row.month}>
          <td className="ce-number">{row.month}</td>
          <td className="ce-number">{formatNumber(row.gross)}</td>
          <td className="ce-number">{formatNumber(row.recovery)}</td>
          <td className="ce-number ff-value"><strong>{formatNumber(row.net)}</strong>
            <span className="fd-track" aria-hidden="true"><i className="fd-paid" style={{width:100*row.net/peak+"%"}}/></span>
          </td>
          <td className="ce-number">{formatNumber(row.cumulative)}</td>
        </tr>)}
      </Grid>
      <Pager page={page} set={go} size={size} total={months.length}/>
    </>}
  </div>;
}
