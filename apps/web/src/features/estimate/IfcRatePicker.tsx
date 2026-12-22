import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BoqElement, EstimateBook } from "@sitekeep/shared";
import { useLoad, useProject } from "../../app/context/project";
import { ApiError, get } from "../../shared/api/client";
import type { Book } from "../coordination/boq-editor";
import { unitLabel } from "../coordination/boq-report";
import { norm } from "./calculate";
import { estimateOptions, planRate, type PlannedRate } from "./ifc-rate";
import { NormSuggestions } from "./NormSuggestions";
import { normOptions } from "./norm-suggestions";
import "./ifc-rate.css";

type Props={book:Book;elements:BoqElement[];onApply:(plan:PlannedRate & {guid?:string})=>void};

export function IfcRatePicker({book,elements,onApply}:Props) {
  const {id}=useProject();
  const {t,i18n}=useTranslation("coordination",{keyPrefix:"ifcPicker"});
  const {t:boq}=useTranslation("coordination",{keyPrefix:"boqEdit"});
  const nf=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
  const value=(v:number|null)=>v===null ? "—" : nf.format(v);
  const {data,error,reload}=useLoad(async()=>{
    try {return await get<EstimateBook>("/projects/"+id+"/estimates");}
    catch(e) {
      if(e instanceof ApiError && e.status===403) throw new Error(t("denied"));
      throw e;
    }
  },[id]);
  const {t:library}=useTranslation("coordination",{keyPrefix:"estimatesNorm"});
  const options=useMemo(()=>data ? [...estimateOptions(data,key=>t(key)),
    ...normOptions(data,d=>library("rate")+" · "+library(d))] : [],[data,t,library]);
  const [query,setQuery]=useState("");
  const [scope,setScope]=useState("");
  const [selected,setSelected]=useState("");
  const [code,setCode]=useState("");
  const filtered=useMemo(()=>{
    const q=norm(query);
    return options.filter(r=>(!scope || r.id.startsWith(scope)) && (!q || norm(r.label).includes(q)));
  },[options,scope,query]);
  const item=filtered.find(r=>r.id===selected);
  const plan=item && planRate(book,item,code);
  const previous=plan && "previous" in plan && plan.previous;
  const choose=(key:string)=>{
    setSelected(key);
    const row=filtered.find(r=>r.id===key);
    setCode(row && row.code.length<=40 ? row.code : "");
  };
  if(error) return <div className="bqe-paste" role="alert">{error} <button type="button" onClick={reload}>{t("retry")}</button></div>;
  if(!data) return <p role="status">{t("loading")}</p>;
  if(!options.length) return <p className="bqe-empty" role="status">{t("empty")}</p>;
  return <section className="bqe-paste ifc-rate" aria-label={t("title")} onKeyDown={e=>{
    if(e.key==="Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  }}>
    {elements.length>0 && options.some(o=>!o.id.startsWith("price:")) &&
      <NormSuggestions elements={elements} rows={options} book={book} onApply={onApply}/>}
    <div className="ifc-rate-fields">
      <label>{t("source")}
        <select value={scope} onChange={e=>{setScope(e.target.value);choose("");}}>
          <option value="">{t("all")}</option>
          <option value="work:">{t("works")}</option>
          <option value="price:">{t("prices")}</option>
          <option value="norm:">{library("title")}</option>
        </select>
      </label>
      <label>{t("search")}
        <input data-testid="boq-estimate-search" type="search" value={query}
          onChange={e=>{setQuery(e.target.value);choose("");}}/>
      </label>
    </div>
    <label>{t("line",{n:data.revision})}
      <select data-testid="boq-estimate-source" value={selected} onChange={e=>choose(e.target.value)}>
        <option value="">{t("choose")}</option>
        {filtered.slice(0,300).map(r=><option key={r.id} value={r.id}>{r.label} · {value(r.price)} VND</option>)}
      </select>
    </label>
    {!filtered.length && <small>{t("noMatch")}</small>}
    {filtered.length>300 && <small>{t("limited",{n:filtered.length})}</small>}
    {item && plan && <>
      <div>{item.label}</div>
      <div className="ifc-rate-fields">
        <label>{t("code")}
          <input data-testid="boq-estimate-code" maxLength={40} value={code} onChange={e=>setCode(e.target.value)}/>
        </label>
        {"error" in plan ? <div role="alert" className="error">{t(plan.error)}</div> :
          <div role="status">
            <small>{t(item.id.startsWith("price:") ? "delivered" : "direct")}</small>
            {value(item.price)} VND / {item.unit}{" → "}
            <strong>{value(Number(plan.rate.price))} VND / {unitLabel(plan.rate.unit,boq("count"))}</strong>
          </div>}
      </div>
      {previous && <div className="ifc-rate-previous">
        <b>{previous.code} · {previous.name}</b> · {t("old")} {previous.price || "—"} VND
        <small>{previous.source}</small>
      </div>}
      <small>{t("help")}</small>
      <button type="button" className="primary" data-testid="boq-estimate-apply" disabled={"error" in plan}
        onClick={()=>{if(!("error" in plan))onApply(plan);}}>{t(previous ? "update" : "append")}</button>
    </>}
  </section>;
}
