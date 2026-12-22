import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {InputPrice,PriceEvent} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {get} from "../../shared/api/client";
import {Grid,Pager,Source,origins,type Quote,type Tools} from "./Controls";
import {norm,priceName,typeNames,value} from "./calculate";
import {tr} from "./labels";
import {canCompare,delivered,exactMatch,monthlyChanges,observations,priceDifference,type Observation} from "./supplier";
import {SupplierPreview} from "./SupplierPreview";
import "./supplier.css";

type History={revision:number;events:PriceEvent[]};
async function readHistory(id:string,revision:number):Promise<History>{
  const path="/projects/"+id+"/estimates/price-history";
  let query="";
  const events:PriceEvent[]=[];
  do{
    const page=await get<History & {next?:{after:number;priceId:string}|null}>(path+query);
    if(page.revision!==revision)return {revision:page.revision,events:[]};
    events.push(...page.events);
    query=page.next?"?after="+page.next.after+"&priceId="+page.next.priceId:"";
  }while(query);
  return {revision,events};
}
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplier"});
const signed=(n:number|null)=>(n!==null && n>0 ? "+" : "")+value(n);
const percentLabel=new Intl.NumberFormat("vi-VN",{maximumFractionDigits:2,signDisplay:"exceptZero"});
const rowId=(r:Observation)=>r.current ? r.price.id : r.price.id+"@"+(r.revision??r.removed);
const spec=(p:InputPrice)=>[p.code,p.name,p.unit].filter(Boolean).join(" · ");

export function SupplierPanel({tools}:{tools:Tools}){
  const {t}=useLabels();
  const {id,book,quotes,report}=tools;
  const {data,error,reload}=useLoad(()=>readHistory(id,book.revision),[id,book.revision]);
  const [reference,pick]=useState(()=>book.prices.find(p=>report.consumption.has(p.id))?.id??"");
  const [archived,showArchive]=useState(false);
  const stale=data && data.revision!==book.revision;
  const events=error || stale ? undefined : data?.events;
  const rows=useMemo(()=>observations(book.prices,events??[],quotes),[book.prices,events,quotes]);
  const current=useMemo(()=>new Map(rows.filter(r=>r.current).map(r=>[r.price.id,r])),[rows]);
  const history=rows.filter(r=>!r.current);
  const fromArchive=!!history.length && (archived || !book.prices.length);
  const choices=fromArchive ? history : book.prices.map(p=>current.get(p.id)!);
  const anchor=choices.find(r=>rowId(r)===reference) ??
    choices.find(r=>report.consumption.has(r.price.id)) ?? choices[0];
  const files=useMemo(()=>new Map(quotes.map(q=>[q.versionId,q])),[quotes]);
  return <>
    <section className="card ce-panel">
      <div className="row wrap">
        <h2 className="spacer">{t("title")}</h2>
        {!!history.length && !!book.prices.length &&
          <label className="ce-check"><input type="checkbox" checked={archived}
            onChange={e=>{showArchive(e.target.checked);pick("");}}/>{t("showHistory")}</label>}
      </div>
      {error ? <div className="ce-warning row wrap" role="alert">{t("historyFailed")} <button onClick={reload}>{tr("retry")}</button></div> :
        stale ? <p role="alert" className="ce-warning">{t("historyStale")}</p> :
        !data && <p role="status">{t("historyLoading")}</p>}
      {anchor ? <>
        <RateSelect rows={choices} files={files} test="supplier-anchor" id={rowId(anchor)} set={pick} label={t("anchor")}/>
        <p className="muted">{t("matchHint")}</p>
      </> : <p>{tr("inputHint")}</p>}
    </section>
    {anchor && <Comparison key={rowId(anchor)} {...{anchor,tools,rows,files}}/>}
  </>;
}

type Files=Map<string,Quote>;
function sourceName(p:InputPrice,files:Files){
  return p.supplier || (p.versionId && files.get(p.versionId)?.fileName) || origins()[p.source]+" · "+p.id.slice(0,8);
}

function RateSelect({rows,files,id,set,label,test}:{
  rows:Observation[];files:Files;id:string;set:(id:string)=>void;label:string;test:string;
}){
  const {t}=useLabels();
  const [query,search]=useState("");
  const q=norm(query);
  const matches=q ? rows.filter(({price:p})=>norm(priceName(p)+" "+sourceName(p,files)).includes(q)) : rows;
  const options=matches.slice(0,300);
  const active=rows.find(r=>rowId(r)===id);
  if(active && !options.includes(active))options.unshift(active);
  return <>
    <div className="supplier-select">
      <label>{tr("searchPrices")}<input type="search" value={query} aria-label={tr("searchPrices")+" · "+label}
        placeholder={tr("searchSupplier")} onChange={e=>search(e.target.value)}/></label>
      <label>{label}<select data-testid={test} value={id} onChange={e=>{set(e.target.value);search("");}}>
        {!id && <option value="">{label}…</option>}
        {options.map(r=>{
          const p=r.price,file=p.versionId && files.get(p.versionId);
          const text=[typeNames[p.kind],spec(p),sourceName(p,files),value(delivered(p)),p.date,
            file && file.fileName+" V"+file.version,p.sheet,p.row||"",!r.current && "#"+(r.revision??r.removed)].filter(Boolean).join(" · ");
          return <option key={rowId(r)} value={rowId(r)}>{text}</option>;
        })}
      </select></label>
    </div>
    {!matches.length ? <p role="status">{tr("noMatches")}</p> :
      matches.length>300 && <p role="status" className="muted">{t("limit")}</p>}
  </>;
}

function Comparison({anchor,tools,rows,files}:{anchor:Observation;tools:Tools;rows:Observation[];files:Files}){
  const {t}=useLabels();
  const {id,quotes,book}=tools;
  const [extras,compare]=useState<string[]>([]);
  const [target,setTarget]=useState<{price:InputPrice;revision:number}>();
  const base=anchor.price;
  const used=anchor.current && tools.report.consumption.has(base.id);
  const eligible=rows.filter(r=>r.current && canCompare(base,r.price) && !exactMatch(base,r.price));
  const other=eligible.filter(r=>!extras.includes(r.price.id));
  const selected=new Map(eligible.filter(r=>extras.includes(r.price.id)).map(r=>[r.price.id,r.price]));
  const relevant=rows.filter(({price:p})=>{
    const added=selected.get(p.id);
    return exactMatch(base,p) || (added && exactMatch(added,p));
  });
  const list=relevant.filter(r=>r.current || r===anchor)
    .sort((a,b)=>(delivered(a.price)??Infinity)-(delivered(b.price)??Infinity));
  const priced=list.filter(r=>r.current && r.price.price!==null);
  const lowest=priced.length>1 ? delivered(priced[0]!.price) : null;
  return <>
    <section className="card ce-panel supplier-comparison">
      <div className="row wrap"><h3 className="spacer">{typeNames[base.kind]} · {spec(base)}</h3>
        <span className="muted">{tr("sitePricePrefix")} {value(delivered(base))} {tr("currencyPer")}{base.unit}</span>
      </div>
      {!!other.length && <RateSelect rows={other} files={files} id="" set={id=>{if(id)compare([...extras,id]);}}
        test="supplier-add" label={t("alternative")}/>}
      {(!anchor.current || !used) && <p className="ce-tip">{t(!anchor.current?"readOnly":"unused")}</p>}
      <Grid label={t("title")} headers={[tr("specification"),tr("source"),tr("unitPrice"),tr("freight"),
        tr("sitePrice"),tr("variance"),tr("actions")]}>
        {list.map(r=>{
          const p=r.price,total=delivered(p),alt=r.current && selected.has(p.id);
          const {delta,percent}=priceDifference(delivered(base),total);
          return <tr key={rowId(r)} data-testid="supplier-price" data-price-id={p.id}>
            <td className="ce-text">{spec(p)}
              {r===anchor && <small className="supplier-tag">{t("baseline")}{!r.current && " · "+t("archived")}</small>}
              {alt && <small className="ce-warn">{t("alternate")}</small>}
            </td>
            <td className="ce-text"><Source {...{id,p,quotes}}/>
              {r.upload && <small className="muted">{t("uploaded")} · {r.date}</small>}
            </td>
            <td className="ce-number" data-label={tr("unitPrice")}>{value(p.price)}</td>
            <td className="ce-number" data-label={tr("freight")}>{value(p.freight)}</td>
            <td className="ce-number" data-label={tr("sitePrice")}><strong>{value(total)}</strong>
              {r.current && lowest!==null && total===lowest && <small className="supplier-tag">{t("best")}</small>}
            </td>
            <td className="ce-number" data-label={tr("variance")}>{signed(delta)}{percent!==null && <small className="muted">{percentLabel.format(percent)}%</small>}</td>
            <td>{r!==anchor && used && <button type="button" className="small" disabled={total===null}
              data-testid="supplier-use" onClick={()=>setTarget({price:p,revision:book.revision})}>{t("preview")}</button>}
              {alt && <button type="button" className="small" onClick={()=>compare(extras.filter(x=>x!==p.id))}>{tr("remove")}</button>}
            </td>
          </tr>;
        })}
      </Grid>
      {list.length===1 && <p>{t("one")}</p>}
      <p className="muted">{tr("priceHint")}</p>
    </section>
    <Trend {...{tools,files}} points={relevant}/>
    {target && <SupplierPreview tools={tools} base={base} target={target.price} revision={target.revision}
      close={()=>setTarget(undefined)}/>}
  </>;
}

function Trend({tools,points,files}:{tools:Tools;points:Observation[];files:Files}){
  const {t}=useLabels();
  const [filter,set]=useState(""),[page,go]=useState(0);
  const changes=monthlyChanges(points);
  const sources=new Map(points.map(r=>[r.source,sourceName(r.price,files)]));
  const active=sources.has(filter) ? filter : "";
  const rows=active ? points.filter(r=>r.source===active) : points;
  const max=rows.reduce((m,r)=>r.date ? Math.max(m,delivered(r.price)??0) : m,0);
  const start=Math.min(page,Math.max(0,Math.ceil(rows.length/30)-1))*30;
  return <section className="card ce-panel supplier-trend" data-testid="supplier-trend">
    <div className="row wrap ce-tools"><h3 className="spacer">{t("trend")}</h3>
      <select aria-label={tr("source")} value={active} onChange={e=>{set(e.target.value);go(0);}}>
        <option value="">{t("all")}</option>
        {Array.from(sources,([id,name])=><option value={id} key={id}>{name}</option>)}
      </select>
    </div>
    <p className="muted">{t("trendHint")}</p>
    <Grid label={t("trend")} headers={[t("month"),tr("source"),tr("sitePrice"),t("prior"),tr("revision")]}>
      {rows.slice(start,start+30).map(r=>{
        const p=r.price,total=delivered(p),{delta,percent}=changes.get(r)!;
        return <tr key={rowId(r)} data-testid="supplier-observation">
          <td className="supplier-month">{r.date ? r.date.slice(0,7) : t("undated")}
            {r.upload && <small className="muted">{t("uploaded")} · {r.date}</small>}
          </td>
          <td className="ce-text"><Source id={tools.id} p={p} quotes={tools.quotes}/>
            <small className="muted">{spec(p)}</small></td>
          <td className="ce-number"><div className="supplier-bar">
            {total!==null && !!r.date && <span aria-hidden="true"><i className={r.current?"current":""}
              style={{width:(max ? 100*total/max : 0)+"%"}}/></span>}
            <strong>{value(total)}</strong>
          </div></td>
          <td className="ce-number" data-label={t("prior")}>{signed(delta)}
            {percent!==null && <small className="muted">{percentLabel.format(percent)}%</small>}</td>
          <td>{t(r.current?"current":"archived")} {r.revision && "#"+r.revision}
            {r.removed && <small>{t("removed")} #{r.removed}</small>}</td>
        </tr>;
      })}
    </Grid>
    <Pager page={start/30} set={go} total={rows.length}/>
    <p className="muted">{t("priorHint")}</p>
  </section>;
}
