import {useState} from "react";
import {Link,useNavigate,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import type {CostRecord,CostSummary,ExecutionView,FieldCommand,FieldIssue,SiteRef} from "@sitekeep/shared";
import {ApiError,get,post} from "../../shared/api/client";
import {useLoad} from "../../app/context/project";
import {formatDay} from "../../shared/lib/format";
import {Editor} from "./Controls";
import {money} from "./calculate";
import {tr,costLabel} from "./labels";
import {fieldFinance} from "@sitekeep/shared";
import {FinanceRegister} from "./FinanceRegister";
import {FinanceForecast} from "./FinanceForecast";
import {PaymentDossier} from "./PaymentDossier";
import {FieldDashboard} from "./FieldDashboard";
import {FieldCertificates} from "./FieldCertificates";
import {FieldVariations} from "./FieldVariations";
import type {FieldTools} from "./field-tools";
import {InspectionLinks,siteHeld} from "./field-inspections";
import {FieldReport} from "./FieldReport";
import "./field.css";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"execution"});
const sections=["summary","variations","certificates","finance","payments","budgetTab","forecast"] as const;
const root=(id:string)=>"/projects/"+id+"/estimates";
const ledger=(id:string)=>"/projects/"+id+"/bim5d/ledger";

export function FieldPage({id}:{id:string}){
  const {t}=useLabels();
  const [params,set]=useSearchParams();
  const [tick,update]=useState(0);
  const {data,error,reload}=useLoad(async()=>{
    try{
      return (await get<CostSummary[]>(root(id)+"/ledger")).filter(r=>r.stage==="contract"&&r.finalizedAt);
    }catch(e){
      if(e instanceof ApiError&&e.status===403)throw Error(tr("accessRequired"));
      throw e;
    }
  },[id]);
  const selected=params.get("contract")??data?.[0]?.id??"";
  const contract=data?.find(r=>r.id===selected);
  const area=sections.find(k=>k===params.get("panel"))??"summary";
  return <div className="ce-field">
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("track")}</h2>
        <Link className="btn small" to={ledger(id)}>{costLabel("ledger")}</Link>
        <button className="small" onClick={()=>{reload();update(i=>i+1);}}>{tr("refresh")}</button>
      </div>
      {error?<p role="alert" className="ce-warning">{error}</p>:!data?<p role="status">{tr("loading")}</p>:
        !data.length?<p className="ce-tip" data-testid="field-empty">{t("noContract")}</p>:<>
          <div className="fe-contract">
            <label>{t("pick")}
              <select data-testid="field-contract" value={contract?.id??""} onChange={e=>set({contract:e.target.value,panel:area})}>
                {!contract&&<option disabled value="">{t("unavailable")}</option>}
                {data.map(r=><option key={r.id} value={r.id}>#{r.number} · {r.title}{r.party?" · "+r.party:""} · {formatDay(r.date)}</option>)}
              </select>
            </label>
            {contract&&<div><span className="muted">{t("original")}</span><strong>{money(contract.total)} đ</strong></div>}
          </div>
          {contract&&<div role="group" aria-label={t("field")} className="fe-nav">
            {sections.map(k=><button type="button" key={k} data-testid={"field-tab-"+k} aria-pressed={k===area}
              onClick={()=>set({contract:selected,panel:k})}>{t(k)}</button>)}
          </div>}
        </>}
    </section>
    {!error&&contract&&<Register id={id} area={area} key={selected+"-"+tick} contract={contract}/>}
  </div>;
}

type Props={id:string;area:typeof sections[number];contract:CostSummary};
function Register({id,area,contract}:Props){
  const {t}=useLabels();
  const endpoint=root(id)+"/execution/"+contract.id;
  const {data:view,setData,error,reload}=useLoad(()=>get<ExecutionView>(endpoint),[endpoint]);
  const inspections=useLoad(()=>get<SiteRef[]>(root(id)+"/site-inspections"),[id]);
  const site={projectId:id,refs:inspections.error?null:inspections.data,failed:!!inspections.error,
    refresh:()=>{inspections.setData(null);inspections.reload();}};
  const [settling,settle]=useState(false);
  const [notice,say]=useState("");
  if(error)return <p className="ce-warning" role="alert">{error} <button onClick={reload}>{tr("retry")}</button></p>;
  if(!view)return <p role="status">{tr("loading")}</p>;
  const issue=(code:FieldIssue)=>t(code);
  const revision=view.revision;
  async function send(cmd:FieldCommand){
    try{
      const next=await post<ExecutionView>(endpoint,{revision,...cmd});
      setData(next);
      say(t("saved")+" "+next.revision);
    }catch(e){
      if(e instanceof ApiError){
        const code=(e.body as {details?:{issue?:FieldIssue}})?.details?.issue;
        if(code==="siteHold"){site.refresh();throw Error(issue(code));}
        if(e.status===409)throw Error(t("stale"));
        if(code)throw Error(issue(code));
      }
      throw e;
    }
  }
  const tools={view,send,issue,site};
  const totals=fieldFinance(view);
  const hasCertificate=view.entries.some(e=>e.status==="approved"&&e.kind==="certificate");
  return <>
    <div className="row wrap ce-tools">
      <span className="muted small spacer" role="status">{notice||t("revision")+" "+revision}</span>
      <FieldReport view={view} site={site}/>
      {hasCertificate&&<button className="small" data-testid="field-settle" onClick={()=>settle(true)}>{t("create")}</button>}
    </div>
    {area!=="summary"&&<div className="ce-stats">
      <div><span>{t("revised")}</span><strong>{money(view.revised)} đ</strong></div>
      <div><span>{t("certified")}</span><strong>{money(view.certified)} đ</strong></div>
      <div><span>{t("cashPaid")}</span><strong data-testid="field-cashPaid">{money(totals.cashPaid)} đ</strong></div>
      <div><span>{t("balance")}</span><strong data-testid="field-due">{money(totals.due)} đ</strong></div>
    </div>}
    {area==="summary"?<FieldDashboard view={view} id={id}/>:
      area==="finance"?<Finances tools={tools}/>:
      area==="forecast"?<FinanceForecast id={id} view={view}/>:area==="certificates"||area==="payments"?
      <FieldCertificates key={area} tools={tools} mode={area}/>:
      <FieldVariations key={area} tools={tools} mode={area==="budgetTab"?"budget":"variations"}/>}
    {settling&&<Settle id={id} view={view} site={site} close={()=>settle(false)}/>}
  </>;
}

function Finances({tools}:{tools:FieldTools}){
  const [request,show]=useState("");
  return request?<PaymentDossier view={tools.view} id={request} close={()=>show("")}/>:<FinanceRegister tools={tools} dossier={show}/>;
}

function Settle({id,view,site,close}:{id:string;view:ExecutionView;site:FieldTools["site"];close:()=>void}){
  const ids=[...new Set(view.entries.flatMap(e=>e.kind==="certificate"&&e.status==="approved"?e.inspectionIds??[]:[]))];
  const {t}=useLabels();
  const navigate=useNavigate();
  const [title,rename]=useState(view.contract.title);
  const last=view.entries.reduce((date,e)=>e.kind==="certificate"&&e.status==="approved"&&e.date>date?e.date:date,view.contract.content.date);
  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const [date,changeDate]=useState(today>last?today:last);
  const [note,write]=useState(t("source")+" "+view.revision+" · "+t("certified")+" "+money(view.certified)+" đ");
  async function submit(){
    try{
      const next=await post<CostRecord>(root(id)+"/ledger",{title,date,note,party:view.contract.content.party,
        parentId:view.contract.id,executionRevision:view.revision});
      navigate(ledger(id)+"?record="+next.id);
    }catch(e){
      if(e instanceof ApiError&&(e.body as {details?:{issue?:string}})?.details?.issue==="siteHold"){
        site.refresh();throw Error(t("siteHold"));
      }
      if(e instanceof ApiError&&e.status===409)throw Error(t("stale"));
      throw e;
    }
  }
  return <Editor title={t("create")} onSave={submit} close={close} disabled={siteHeld(site,ids)}>
    <InspectionLinks site={site} ids={ids}/>
    <p className="ce-tip">{t("snapshot")}</p>
    <h3>#{view.contract.number} · {view.contract.title} · {money(view.certified)} đ</h3>
    <label>{costLabel("title")}<input value={title} maxLength={250} required onChange={e=>rename(e.target.value)}/></label>
    <label>{costLabel("date")}<input type="date" value={date} min={last} required onChange={e=>changeDate(e.target.value)}/></label>
    <label>{costLabel("note")}<textarea rows={3} value={note} required maxLength={2000} onChange={e=>write(e.target.value)}/></label>
  </Editor>;
}
