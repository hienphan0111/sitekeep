import {useEffect,useMemo,useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import type {BoqElement} from "@sitekeep/shared";
import type {Book} from "../coordination/boq-editor";
import {unitLabel} from "../coordination/boq-report";
import {norm} from "./calculate";
import type {PlannedRate} from "./ifc-rate";
import {availableElement, planAssignment, suggestRates, type Suggestion} from "./norm-suggestions";
import "./norm-suggestions.css";

type Props={
  book:Book;
  elements:BoqElement[];
  rows:Suggestion["item"][];
  onApply:(plan:PlannedRate & {guid?:string})=>void;
};
const describe=(e:BoqElement)=>[e.ifcClass,e.name,e.type,e.material,e.storey,e.guid].filter(Boolean).join(" · ");

export function NormSuggestions({elements,rows,book,onApply}:Props){
  const {t,i18n}=useTranslation("coordination",{keyPrefix:"estimatesNorm"});
  const {t:boq}=useTranslation("coordination",{keyPrefix:"boqEdit"});
  const {t:picker}=useTranslation("coordination",{keyPrefix:"ifcPicker"});
  const [query,search]=useState("");
  const [guid,choose]=useState("");
  const [filter,find]=useState("");
  const [line,select]=useState("");
  const [code,setCode]=useState("");
  const apply=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(line)apply.current?.scrollIntoView({block:"nearest"});},[line]);
  const format=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
  const filtered=useMemo(()=>{
    const term=norm(query);
    return elements.filter(e=>!book.overrides.has(e.guid) && availableElement(e) && (!term||norm(describe(e)).includes(term)));
  },[elements,query,book.overrides]);
  const element=filtered.find(e=>e.guid===guid);
  const suggestions=useMemo(()=>element?suggestRates(element,rows):[],[element,rows]);
  const matches=useMemo(()=>suggestions.filter(r=>!filter||norm(r.item.label).includes(norm(filter))),[suggestions,filter]);
  const choice=matches.find(r=>r.item.id===line);
  const plan=choice && element && planAssignment(book,element,choice,code);
  const issue=plan && "error" in plan ? plan.error : null;
  const clear=()=>{select("");find("");setCode("");};
  return <details className="norm-suggestions">
    <summary data-testid="norm-suggestions">{t("suggest")}</summary>
    <small>{t("explain")}</small>
    <div className="ifc-rate-fields">
      <label>{boq("manualSearch")}<input type="search" value={query} onChange={e=>{search(e.target.value);choose("");clear();}}/></label>
      <label>{t("element")}
        <select data-testid="norm-element" value={guid} onChange={e=>{choose(e.target.value);clear();}}>
          <option value="">{t("chooseElement")}</option>
          {filtered.slice(0,300).map(e=><option key={e.guid} value={e.guid}>{describe(e)}</option>)}
        </select>
      </label>
    </div>
    {filtered.length>300 && <small>{picker("limited",{n:filtered.length})}</small>}
    {!filtered.length && <small>{t("none")}</small>}
    {element&&<>
      <div>{describe(element)}{element.code && <b> · {boq("code")} {element.code}</b>}</div>
      {!suggestions.length ? <div role="status">{t("noRates")}</div> : <>
        <div className="ifc-rate-fields">
          <label>{t("searchRate")}<input type="search" value={filter} onChange={e=>{find(e.target.value);select("");setCode("");}}/></label>
          <label>{t("suggestions",{n:matches.length})}
            <select data-testid="norm-option" value={line} onChange={e=>{
              const id=e.target.value;
              select(id);
              const row=matches.find(r=>r.item.id===id);
              setCode(row && row.item.code.length<=40 ? row.item.code : "");
            }}>
              <option value="">{t("chooseRate")}</option>
              {matches.slice(0,300).map(r=><option key={r.item.id} value={r.item.id}>
                {r.item.label} · {format.format(r.item.price!)} VND
              </option>)}
            </select>
          </label>
        </div>
        {matches.length>300 && <small>{picker("limited",{n:matches.length})}</small>}
        {choice && plan && <>
          <div>{choice.item.label}<small>{t("reasons")} · {choice.reasons.map(key=>key==="name"?t("elementName"):boq(key)).join(" · ")}</small></div>
          <div className="ifc-rate-fields">
            <label>{picker("code")}<input data-testid="norm-code" maxLength={40} value={code} onChange={e=>setCode(e.target.value)}/></label>
            {issue && <div className="error" role="alert">{issue==="assigned"||issue==="rateConflict"||issue==="mappingLimit"||issue==="staleElement" ?
              t(issue) : picker(issue)}</div>}
            {!("error" in plan)&&<div role="status">
              <small>{picker("direct")}</small>
              {format.format(choice.item.price!)} VND / {choice.item.unit}{" → "}
              <b>{format.format(Number(plan.rate.price))} VND / {unitLabel(plan.rate.unit,boq("count"))}</b>
              <div>{t("measure")} · {format.format(choice.quantity)} {unitLabel(plan.rate.unit,boq("count"))}</div>
              {plan.previous&&<small>{t("reuse")} · {plan.previous.name}</small>}
            </div>}
          </div>
          <small>{t("confirm")}</small>
          <button className="primary" ref={apply} data-testid="norm-apply" type="button" disabled={!!issue}
            onClick={()=>{if(!("error" in plan))onApply({...plan,guid});}}>{t("apply")}</button>
        </>}
      </>}
    </>}
  </details>;
}
