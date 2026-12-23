import {useState} from "react";
import {useTranslation} from "react-i18next";
import type {SiteRef} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {Pager} from "./Controls";
import {norm} from "./calculate";
import {tr} from "./labels";
import type {InspectionSource} from "./field-tools";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteField"});
const maxLinks=30,pageSize=6;

type Props={site:InspectionSource;ids?:string[]};
type PickerProps=Props & {ids:string[];change:(ids:string[])=>void};

export function siteHeld(site:InspectionSource,ids?:string[]){
  return !!ids?.length&&!!site.refs?.some(r=>!r.accepted&&ids.includes(r.id));
}

// Editing a linked certificate requires QA/QC access. Finance records only refer
// to the certificate, and the server rechecks eligibility for those operations.
export function certificateHeld(site:InspectionSource,ids:string[]=[]){
  return ids.some(id=>!site.refs?.some(r=>r.id===id&&r.accepted));
}

export function InspectionPicker({site,ids,change}:PickerProps){
  const {t}=useLabels();
  const [query,find]=useState(""),[page,go]=useState(0),[only,check]=useState(false);
  const search=norm(query);
  const rows=site.refs?.filter(r=>(!only||ids.includes(r.id))&&
    (!search||norm([r.kind,r.code,r.title,r.date].join(" ")).includes(search)))??[];
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1));
  return <fieldset className="fc-inspections" data-testid="field-inspections">
    <legend>{t("title")} · {ids.length}/{maxLinks}</legend>
    <div className="row wrap ce-tools">
      <p className="muted spacer">{t("hint")}</p>
      {site.refs&&<button type="button" className="small" onClick={site.refresh}>{tr("refresh")}</button>}
    </div>
    <InspectionNotice site={site} ids={ids} editing/>
    {!!site.refs?.length&&<>
      <div className="row wrap ce-tools">
        <input type="search" aria-label={t("title")+" · "+tr("filterNameCode")} placeholder={tr("filterNameCode")}
          value={query} onChange={e=>{find(e.target.value);go(0);}}/>
        <label className="ce-check"><input type="checkbox" checked={only}
          onChange={e=>{check(e.target.checked);go(0);}}/>{t("selected")}</label>
      </div>
      {!rows.length&&<p role="status">{tr("noMatches")}</p>}
      <div className="fc-inspection-options">{rows.slice(current*pageSize,(current+1)*pageSize).map(r=>{
        const checked=ids.includes(r.id);
        return <div key={r.id} className="fc-inspection">
          <label className="ce-check">
            <input type="checkbox" value={r.id} data-testid="field-inspection" checked={checked}
              disabled={!checked&&(!r.accepted||ids.length>=maxLinks)}
              onChange={e=>change(e.target.checked?[...ids,r.id]:ids.filter(id=>id!==r.id))}/>
            <span><b>{r.kind.toUpperCase()} · {r.code}</b> · {r.title}<br/>
              <span className="muted">{formatDay(r.date)} · </span><Status record={r}/></span>
          </label>
          <InspectionLink site={site} record={r} short/>
        </div>;
      })}</div>
      <Pager page={current} total={rows.length} size={pageSize} set={go}/>
    </>}
  </fieldset>;
}

export function InspectionLinks({site,ids}:Props){
  const {t}=useLabels();
  if(!ids?.length)return null;
  return <section className="fc-inspections" data-testid="field-inspection-links">
    <h3>{t("title")} · {ids.length}</h3>
    <InspectionNotice site={site} ids={ids}/>
    {site.refs?.filter(r=>ids.includes(r.id)).map(r=>
      <div className="fc-inspection" key={r.id}>
        <div><InspectionLink site={site} record={r}/> · {r.title} · {formatDay(r.date)}</div>
        <Status record={r}/>
      </div>)}
  </section>;
}

function InspectionNotice({site,ids=[],editing}:Props & {editing?:boolean}){
  const {t}=useLabels();
  const {t:field}=useTranslation("coordination",{keyPrefix:"execution"});
  const {refs,failed,refresh}=site;
  if(failed)return <p role="alert" className="ce-warning">{t("failed")} <button type="button" className="small"
    data-testid="field-inspection-retry" onClick={refresh}>{tr("retry")}</button></p>;
  if(!refs)return <p role="status">{tr("loading")}</p>;
  return <>
    {!refs.length&&!ids.length&&<p className="muted">{t("empty")}</p>}
    {ids.some(id=>!refs.some(r=>r.id===id))&&<p className="ce-warning" data-testid="field-inspection-missing">
      {t(editing?"access":"unavailable")}
    </p>}
    {siteHeld(site,ids)&&<p role="alert" className="ce-warning" data-testid="field-inspection-hold">
      {field("siteHold")} {!editing&&<button type="button" className="small" onClick={refresh}>{tr("refresh")}</button>}
    </p>}
  </>;
}

function InspectionLink({site,record:r,short}:{site:InspectionSource;record:SiteRef;short?:boolean}){
  const {t}=useLabels();
  return <a data-testid="field-inspection-link" title={t("open")} target="_blank" rel="noopener noreferrer"
    aria-label={r.kind.toUpperCase()+" · "+r.code+" · "+t("open")}
    href={"/projects/"+encodeURIComponent(site.projectId)+"/qa-qc?panel="+r.kind+"&record="+encodeURIComponent(r.id)}>
    {short?t("open"):r.kind.toUpperCase()+" · "+r.code} ↗
  </a>;
}

function Status({record:r}:{record:SiteRef}){
  const {t}=useLabels();
  return <span data-testid="field-inspection-status" className={"fc-status "+(r.accepted?"approved":"rejected")}>
    {t(r.accepted?"accepted":"held")}
  </span>;
}
