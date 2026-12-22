import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { BoqReport, BoqSettings } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { api, type ModelVersion } from "../../../shared/api/api";
import { ApiError,get,put } from "../../../shared/api/client";
import { budgetPosition,compareLines,groupModels, type ComparedLine } from "../boq-report";
import { Analysis } from "./CenterActions";
import { BoqEditor } from "./BoqEditor";
import { BoqExport, BoqTable } from "./BoqTable";
import { LinkCosts } from "./BoqLinks";
import "./boq.css";

type Selection={to:string;from?:string;changeId?:string};

export function BoqPage() {
  const {t}=useTranslation("coordination");
  const {id}=useProject();
  const [query,setQuery]=useSearchParams();
  const {data,error,reload}=useLoad(()=>api.modelVersions(id),[id]);
  const groups=useMemo(()=>groupModels(data ?? []),[data]);
  const [tick,refresh]=useState(0);
  return <div className="nni-boq">
    <header className="row wrap">
      <div className="spacer"><h2>{t("boq.title")}</h2><div className="muted">{t("boq.intro")}</div></div>
      <button className="small" onClick={()=>{reload();refresh(n=>n+1);}}>{t("scan.refresh")}</button>
    </header>
    {error ? <p role="alert" className="error">{error}</p> : !data ? <p role="status">{t("design.working")}</p> :
      !groups.length ? <div className="card">{t("boq.empty")}</div> :
      <Selector groups={groups} query={query} key={query.toString()+"."+tick} select={v=>{
        if (new URLSearchParams(v).toString()===query.toString()) refresh(n=>n+1);
        else setQuery(v);
      }}/>}
  </div>;
}

function Selector({groups,query,select}:{groups:ModelVersion[][];query:URLSearchParams;select:(v:Selection)=>void}) {
  const {t}=useTranslation("coordination");
  const requested=query.get("to");
  const from=query.get("from");
  const changeId=query.get("changeId");
  const selected=groups.find(g=>g.some(v=>v.id===requested));
  const [file,setFile]=useState((selected ?? groups[0]!)[0]!.fileId);
  const list=groups.find(g=>g[0]!.fileId===file) ?? groups[0]!;
  const [target,setTarget]=useState(selected && requested ? requested : list[0]!.id);
  const index=list.findIndex(v=>v.id===target);
  const earlier=list.slice(index+1);
  const [base,setBase]=useState(earlier.some(v=>v.id===from) ? from! : "");
  const valid=!!selected && index>=0 && target===requested && base===(from ?? "") && (!changeId || !!base);
  const invalid=(!!requested || !!from || !!changeId) && (!selected || (!!from && !selected.some(v=>v.id===from &&
    selected.some(n=>n.id===requested && n.version>v.version))) || (!!changeId && !from));
  const opt=(v:ModelVersion)=><option value={v.id} key={v.id}>V{v.version}</option>;
  const pair:Selection={to:target,...(base && {from:base}),...(valid && changeId && {changeId})};
  return <>
    <form className="card boq-picker" onSubmit={e=>{e.preventDefault();select(pair);}}>
      <label>{t("scan.model")}
        <select name="model" value={file} onChange={e=>{
          const id=e.target.value;
          setFile(id);setTarget(groups.find(g=>g[0]!.fileId===id)![0]!.id);setBase("");
        }}>{groups.map(g=>{
          const f=g[0]!;
          return <option key={f.fileId} value={f.fileId}>{f.fileName} · {f.folderPath}</option>;
        })}</select>
      </label>
      <label>{t("boq.version")}
        <select name="to" value={target} onChange={e=>{
          const next=e.target.value;
          setTarget(next);
          if (list.findIndex(v=>v.id===base)<=list.findIndex(v=>v.id===next)) setBase("");
        }}>{list.map(opt)}</select>
      </label>
      <label>{t("boq.baseline")}
        <select name="from" value={base} onChange={e=>setBase(e.target.value)}>
          <option value="">{t("boq.single")}</option>{earlier.map(opt)}
        </select>
      </label>
      <button type="submit" className="primary">{t("boq.select")}</button>
    </form>
    {invalid && <div className="error" role="alert">{t("impact.invalid")}</div>}
    {valid && <LoadBoq fileId={file} query={new URLSearchParams(pair).toString()} reload={()=>select(pair)}/>}
  </>;
}

function LoadBoq({fileId,query,reload}:{fileId:string;query:string;reload:()=>void}) {
  const {t}=useTranslation("coordination");
  const {id}=useProject();
  const path="/projects/"+id+"/boq";
  const [loaded,setLoaded]=useState<{report:BoqReport;settings:BoqSettings}>();
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  useEffect(()=>{
    const ac=new AbortController();
    const signal=ac.signal;
    let timer:number|undefined, attempts=0;
    async function load() {
      try {
        const settings=await get<BoqSettings>(path+"/settings/"+fileId,{signal});
        const report=await get<BoqReport>(path+"/report?"+query,{signal});
        if (signal.aborted) return;
        if (settings.revision!==report.revision) setError(t("boq.unsaved"));
        else setLoaded({report,settings});
      } catch(e) {
        if (signal.aborted) return;
        if (e instanceof ApiError && e.status===409 && ++attempts<45) {
          setPending(true);timer=window.setTimeout(load,Math.min(5000,attempts*1000));
        } else setError(e instanceof ApiError && e.status===403 ? t("boq.guard") : (e as Error).message);
      }
    }
    void load();
    return ()=>{ac.abort();window.clearTimeout(timer);};
  },[path,fileId,query,t]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!loaded) return <p role="status">{t(pending ? "impact.indexing" : "design.working")}</p>;
  return <Results {...loaded} path={path} reload={reload}/>;
}

function Results({report:r,settings,path,reload}:{report:BoqReport;settings:BoqSettings;path:string;reload:()=>void}) {
  const {id}=useProject();
  const {t,i18n}=useTranslation("coordination");
  const [editing,setEditing]=useState(false);
  const [review,setReview]=useState(false);
  const lines=useMemo(()=>compareLines(r.before?.lines ?? null,r.after.lines),[r]);
  const elements=useMemo(()=>[...new Map([...(r.before?.elements ?? []),...r.after.elements].map(e=>[e.guid,e])).values()],[r]);
  const versions=(r.from ? "V"+r.from.version+" → " : "")+"V"+r.to.version;
  const nf=new Intl.NumberFormat(i18n.language);
  const signed=new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"});
  const money=(n:number|null,showSign=false)=>n===null ? "—" : (showSign ? signed : nf).format(n);
  const {before,after,delta,budget}=r;
  const status=budgetPosition(budget,after.total);
  const changes="/projects/"+id+"/coordination/changes?"+new URLSearchParams({from:r.from?.id ?? "",to:r.to.id});
  const gap=before?.incomplete || after.incomplete;
  const partial=after.total===null || before?.total===null;
  return <>
    {r.change && <LinkCosts report={{...r,change:r.change}}/>}
    <div className="row wrap boq-tools">
      <div className="spacer">
        <h2>{r.to.fileName} · {versions}</h2>
        <span className="small muted">{t("boq.revision")} #{r.revision} · {t("boq.unitVnd")} · {r.change ? "DCR-"+r.change.number : t("boq.scope")}</span>
      </div>
      {settings.admin && <button className="primary" data-testid="boq-edit" onClick={()=>setEditing(true)}>{t("boqEdit.title")}</button>}
      {settings.admin && <button aria-expanded={review} onClick={()=>setReview(!review)}>{t("boq.ai")}</button>}
      {r.from && <Link className="btn small" to={changes}>{t("impact.tab")}</Link>}
      <BoqExport report={r} lines={lines} versions={versions}/>
    </div>
    {editing && <BoqEditor settings={settings} elements={elements} fileName={r.to.fileName} onClose={()=>setEditing(false)}
      onSave={async input=>{await put(path+"/settings/"+r.to.fileId,input);setEditing(false);reload();}}/>}
    {review && <div className="card center-review">
      <div className="muted small">{t("boq.aiHint")}</div>
      <Analysis path={[path,"review",r.to.id,r.from?.id ?? "single",r.change?.id ?? "all"].join("/")}/>
    </div>}
    {gap && <div className="boq-warn" role="alert">{t("boq.gap")}</div>}
    {partial && <div className="boq-warn">{!settings.rates.length && settings.admin ? t("boq.priceHint") : t("boq.missing")}</div>}
    <div className="boq-stats" data-testid="boq-stats">
      <div><span>{t("boq.total")} · V{r.to.version}</span><strong>{money(after.total)}</strong>
        <small>{after.total===null ? t("boq.subtotal")+" · "+money(after.subtotal) : t("boq.unitVnd")}</small></div>
      {before && <div><span>{t("impact.delta")}</span><strong>{money(delta,true)}</strong>
        <small>V{r.from?.version} · {money(before.total)}</small></div>}
      <div><span>{t("boq.coverage")}</span><strong>{after.pricedCount}/{after.elements.length}</strong>
        <small>{before ? "V"+r.from?.version+" · "+before.pricedCount+"/"+before.elements.length : t("boq.elements")}</small></div>
      {!r.change && <div><span>{t("boq.budget")}</span><strong>{money(budget)}</strong>
        <small className={status && status.remaining<0 ? "boq-bad" : ""}>{status
          ? t(status.remaining<0 ? "boq.over" : "boq.remaining")+" · "+money(Math.abs(status.remaining))
          : t(budget===null ? "boq.notSet" : "boq.unavailable")}</small></div>}
    </div>
    {status && <section className="card boq-budget">
      <div className="row wrap"><b>{t("boq.used")}</b><span className="spacer"/>
        <span>{money(after.total)} / {money(budget)} VND</span>
        {status.percent!==null && <b>{status.percent.toLocaleString(i18n.language,{maximumFractionDigits:2})}%</b>}
      </div>
      <div className="boq-track"><div className={status.remaining<0 ? "boq-over" : ""}
        style={{width:Math.min(100,status.percent ?? (status.remaining<0 ? 100 : 0))+"%"}}/></div>
    </section>}
    <CostsChart lines={lines} comparison={!!before}/>
    <BoqTable report={r} lines={lines}/>
  </>;
}

function CostsChart({lines,comparison}:{lines:ComparedLine[];comparison:boolean}) {
  const {t,i18n}=useTranslation("coordination");
  const amount=(l:ComparedLine)=>Math.max(l.after ?? 0,l.before ?? 0);
  const ranked=lines.filter(l=>amount(l)>0).sort((a,b)=>amount(b)-amount(a)).slice(0,6);
  if (!ranked.length) return null;
  const max=amount(ranked[0]!);
  const nf=new Intl.NumberFormat(i18n.language);
  return <section className="card boq-chart">
    <div className="row wrap"><h2 className="spacer">{t("boq.chart")} · VND</h2>
      {comparison && <span className="small"><i/>{t("impact.before")}</span>}
      <span className="small"><i className="boq-now"/>{t("impact.after")}</span>
    </div>
    {ranked.map(line=><div key={line.code} className="boq-series">
      <b>{line.code} · {line.name}</b>
      <div>{(comparison ? [line.before,line.after] : [line.after]).map((v,i)=>
        <div key={i} className="boq-bar"><div>
          <i className={!comparison || i ? "boq-now" : ""} style={{width:100*(v ?? 0)/max+"%"}}/>
        </div><span>{v===null ? "—" : nf.format(v)}</span></div>)}</div>
    </div>)}
  </section>;
}
