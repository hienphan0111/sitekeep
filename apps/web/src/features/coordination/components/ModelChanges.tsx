import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  IFC_DISCIPLINES, modelFieldLabel, type IfcDiscipline, type ImpactSum,
  type ModelImpactDto, type ModelImpactRow, type ModelImpactTotal,
} from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { api, type ModelVersion } from "../../../shared/api/api";
import { ApiError, get } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";
import { Report } from "../../nni/ReportActions";
import { reportUrl } from "../boq-report";
import { CreateDesignRequest } from "./DesignRequests";
import { Analysis } from "./CenterActions";
import { coverage, kinds, measurements, matchesChange, metrics, modelPairs, reasons, viewerLink, type Metric } from "../model-impact";
import "./model-changes.css";

type Role = IfcDiscipline | "auto";
type Pair = {from:string; to:string; discipline:Role};

export function ModelChanges() {
  const { t }=useTranslation("coordination");
  const { id }=useProject();
  const {data,error,reload}=useLoad(()=>api.modelVersions(id),[id]);
  const groups=useMemo(()=>modelPairs(data ?? []),[data]);
  const [query,setQuery]=useSearchParams();
  return <div className="ifc-impact">
    <div className="row wrap">
      <div className="spacer"><h2>{t("impact.title")}</h2><span className="muted">{t("impact.subtitle")}</span></div>
      <button className="small" onClick={reload}>{t("scan.refresh")}</button>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : !data ? <p role="status">…</p>
      : !groups.length ? <p className="card">{t("impact.empty")}</p>
      : <Selector key={query.toString()} groups={groups} query={query} apply={p=>setQuery({...p})}/>}
  </div>;
}

function Selector({groups,query,apply}:{groups:ModelVersion[][];query:URLSearchParams;apply:(pair:Pair)=>void}) {
  const { t }=useTranslation("coordination");
  const requested=query.has("from") || query.has("to");
  const match=groups.find(group=>group.some(v=>v.id===query.get("from") &&
    group.some(n=>n.id===query.get("to") && n.version>v.version)));
  const discipline=IFC_DISCIPLINES.find(d=>query.get("discipline")===d) ?? "auto";
  const [file,setFile]=useState((match ?? groups[0]!)[0]!.fileId);
  const list=groups.find(group=>group[0]!.fileId===file) ?? groups[0]!;
  const [pair,setPair]=useState<Pair>({
    from:match ? query.get("from")! : list[1]!.id, to:match ? query.get("to")! : list[0]!.id,discipline,
  });
  const toIndex=list.findIndex(v=>v.id===pair.to);
  const valid=toIndex>=0 && list.findIndex(v=>v.id===pair.from)>toIndex;
  const submitted=valid && !!match && query.get("from")===pair.from && query.get("to")===pair.to && discipline===pair.discipline;
  const [generation,setGeneration]=useState(0);
  const option=(v:ModelVersion)=><option key={v.id} value={v.id}>V{v.version}</option>;
  return <>
    <form className="card impact-selector" onSubmit={e=>{
      e.preventDefault();
      if (!valid) return;
      if (submitted) setGeneration(n=>n+1); else apply(pair);
    }}>
      <label>{t("scan.model")}
        <select value={file} onChange={e=>{
          const group=groups.find(g=>g[0]!.fileId===e.target.value)!;
          setFile(e.target.value);
          setPair({from:group[1]!.id,to:group[0]!.id,discipline:"auto"});
        }}>{groups.map(g=>{const v=g[0]!;return <option key={v.fileId} value={v.fileId}>{v.fileName} · {v.folderPath}</option>;})}</select>
      </label>
      <label>{t("impact.before")}<select value={pair.from} onChange={e=>setPair({...pair,from:e.target.value})}>
        {list.slice(toIndex+1).map(option)}
      </select></label>
      <label>{t("impact.after")}<select value={pair.to} onChange={e=>{
        const index=list.findIndex(v=>v.id===e.target.value);
        const from=list.findIndex(v=>v.id===pair.from)>index ? pair.from : list[index+1]!.id;
        setPair({...pair,to:e.target.value,from});
      }}>{list.slice(0,-1).map(option)}</select></label>
      <label>{t("scan.discipline")}<select value={pair.discipline} onChange={e=>setPair({...pair,discipline:e.target.value as Role})}>
        <option value="auto">{t("impact.auto")}</option>
        {IFC_DISCIPLINES.map(d=><option key={d} value={d}>{t(`scan.${d}`)}</option>)}
      </select></label>
      <button className="primary" type="submit">{t("impact.compare")}</button>
    </form>
    {(!valid || (requested && !match)) && <div role="alert" className="error">{t("impact.invalid")}</div>}
    {submitted && <LoadReport key={generation} pair={pair}/>}
  </>;
}

function LoadReport({pair}:{pair:Pair}) {
  const { t }=useTranslation("coordination");
  const { id }=useProject();
  const [data,setData]=useState<ModelImpactDto>();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const path="/projects/"+id+"/compare/impact";
  const url=path+"?"+new URLSearchParams({...pair});
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number|undefined;
    let attempts=0;
    async function load() {
      try {
        const report=await get<ModelImpactDto>(url,{signal:controller.signal});
        if (!controller.signal.aborted) setData(report);
      } catch(e) {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status===409 && ++attempts<45) {
          setPending(true);
          timer=window.setTimeout(load,Math.min(5000,1000*attempts));
        } else setError((e as Error).message);
      }
    }
    void load();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[url]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p role="status">{t(pending ? "impact.indexing" : "impact.loading")}</p>;
  return <Results data={data} path={[path,pair.from,pair.to,pair.discipline].join("/")}/>;
}

function covered(s:ImpactSum,k:Metric) {
  return coverage(s,k)+"/"+s.count;
}
function scope(r:ModelImpactRow,show:(disc:IfcDiscipline,storey:string|null)=>string) {
  const a=r.before && show(r.before.discipline,r.before.storey);
  const b=r.after && show(r.after.discipline,r.after.storey);
  return a && b && a!==b ? a+" → "+b : (b ?? a)!;
}

function Results({data,path}:{data:ModelImpactDto;path:string}) {
  const { t,i18n }=useTranslation("coordination");
  const { id }=useProject();
  const {from,to,rows}=data;
  const [ai,setAi]=useState(false);
  const [kind,setKind]=useState<typeof kinds[number]>("all");
  const [reason,setReason]=useState<"all"|typeof reasons[number]>("all");
  const [floor,setFloor]=useState("");
  const [find,setFind]=useState("");
  const [limit,setLimit]=useState(50);
  const [selected,setSelected]=useState<ModelImpactRow>();
  const floors=useMemo(()=>[...new Set(rows.flatMap(r=>[r.before,r.after].flatMap(s=>s ? [s.storey] : [])))]
    .sort((a,b)=>(a ?? "").localeCompare(b ?? "",i18n.language,{numeric:true})),[rows,i18n.language]);
  const matched=useMemo(()=>rows.filter(r=>matchesChange(r,kind,reason,floor ? floors[Number(floor)] : undefined,find)),
    [rows,kind,reason,floor,floors,find]);
  const counts=useMemo(()=>kinds.map(k=>k==="all" ? rows.length : rows.filter(r=>r.kind===k).length),[rows]);
  const group=(d:IfcDiscipline,s:string|null)=>t(`scan.${d}`)+" · "+(s ?? t("impact.noFloor"));
  const description=(r:ModelImpactRow)=>r.ambiguous ? t("impact.ambiguous") :
    reasons.filter(k=>r[k]).map(k=>t(`impact.${k}`)).join(" · ");
  const property=(name:string)=>modelFieldLabel(name,i18n.language);
  const link=(r?:ModelImpactRow)=>viewerLink(id,from.versionId,to.versionId,r);
  const warning=[data.excludedIds>0 && t("impact.excluded")+" · "+data.excludedIds,
    (!data.geometryAvailable || !data.detailed) && t("impact.limits")].filter(Boolean).join(" · ");
  const stamp="V"+from.version+" → V"+to.version;
  const number=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
  const book=useMemo(()=>{
    const quantities=data.totals.flatMap(g=>metrics.map(k=>[
      t(`scan.${g.discipline}`),g.storey ?? t("impact.noFloor"),t(`impact.${k}`),
      ...measurements(g.before,g.after,k).map(v=>v ?? "—"),covered(g.before,k)+" → "+covered(g.after,k),
    ]));
    const changes=rows.map(r=>[
      t(`impact.${r.kind}`),r.name ?? "—",r.ifcClass,r.guid,scope(r,group),description(r),
      [...r.changes.filter(c=>c.from!==null || c.to!==null).map(c=>property(c.prop)+" · "+(c.from ?? "—")+" → "+(c.to ?? "—")),
        ...metrics.flatMap(k=>{
          if (k==="count" || (r.before?.[k]==null && r.after?.[k]==null)) return [];
          const a=r.before?.[k],b=r.after?.[k];
          return [t(`impact.${k}`)+" · "+(a==null ? "—" : number.format(a))+" → "+(b==null ? "—" : number.format(b))];
        })].join("\n"),
    ]);
    return {quantities,changes};
  },[data,i18n.language,t]);
  const name=t("quality.element");
  const title=t("impact.title")+" · "+stamp;
  return <>
    <div className="row wrap impact-toolbar">
      <div className="spacer"><h2>{stamp}</h2><span className="muted">{from.fileName} · {t("impact.unchanged")} {data.unchanged}</span></div>
      {rows.some(r=>!r.ambiguous) && <CreateDesignRequest data={data}/>}
      <Link className="btn" to={reportUrl(id,to.versionId,from.versionId)}>{t("boq.tab")}</Link>
      <Link className="btn" to={link()!} data-testid="impact-3d">{t("impact.overlay")}</Link>
      <button aria-expanded={ai} onClick={()=>setAi(!ai)}>{t("impact.ai")}</button>
      <Report title={title} wide compact
        info={[from.fileName+" · "+t("impact.unchanged")+" "+data.unchanged,t("impact.basis"),warning].filter(Boolean).join("\n")}
        headers={[t("scan.discipline"),t("impact.floor"),t("impact.metric"),t("impact.before"),t("impact.after"),t("impact.delta"),t("impact.coverage")]}
        rows={book.quantities} printRows={book.quantities.map(r=>r.map(v=>typeof v==="number" ? number.format(v) : v))} widths={[15,15,21,11,11,11,16]}
        sections={[{title:t("impact.elements"),headers:[t("impact.status"),name,modelFieldLabel("class",i18n.language),
          "GlobalId",t("scan.discipline")+" · "+t("impact.floor"),t("impact.reason"),t("impact.details")],
          rows:book.changes,widths:[9,10,9,20,14,14,24]}]}/>
    </div>
    {warning && <div className="impact-warning">{warning}</div>}
    {ai && <div className="center-review"><Analysis path={path}/></div>}
    <div className="impact-counts">
      {kinds.map((k,i)=><button key={k} aria-pressed={kind===k} data-kind={k} onClick={()=>{
        setKind(k);setFloor("");setReason("all");setFind("");setLimit(50);
      }}><span>{t(`impact.${k}`)}</span><strong>{counts[i]}</strong></button>)}
    </div>
    <Quantities totals={data.totals}/>
    <section className="card impact-log">
      <div className="row wrap"><h2>{t("impact.elements")} · {matched.length}/{rows.length}</h2>
        <div className="spacer"/><span className="small muted">{t("impact.exportAll")}</span></div>
      <div className="impact-filter" onChange={()=>setLimit(50)}>
        <input type="search" aria-label={t("impact.search")} placeholder={t("impact.search")} value={find}
          onChange={e=>setFind(e.target.value)}/>
        <select aria-label={t("impact.floor")} value={floor} onChange={e=>setFloor(e.target.value)}>
          <option value="">{t("impact.allFloors")}</option>
          {floors.map((s,i)=><option key={i} value={i}>{s ?? t("impact.noFloor")}</option>)}
        </select>
        <select aria-label={t("impact.reason")} value={reason} onChange={e=>setReason(e.target.value as typeof reason)}>
          <option value="all">{t("impact.anyReason")}</option>
          {reasons.map(r=><option key={r} value={r}>{t(`impact.${r}`)}</option>)}
        </select>
      </div>
      {!matched.length && <p role="status">{t(rows.length ? "impact.noMatch" : "impact.noChange")}</p>}
      {matched.slice(0,limit).map(r=><div key={r.guid} className="impact-entry" data-kind={r.kind}>
        <strong>{t(`impact.${r.kind}`)}</strong>
        <div><b>{r.name || r.ifcClass}</b><div className="muted small">{r.ifcClass} · {r.guid}</div></div>
        <div>{scope(r,group)}<div className="muted small">{description(r)}</div></div>
        <div className="row wrap">
          <button className="small" onClick={()=>setSelected(r)}>{t("impact.details")}</button>
          {!r.ambiguous && <Link className="btn small" to={link(r)!}>{t("scan.open3d")}</Link>}
        </div>
      </div>)}
      {matched.length>limit && <button onClick={()=>setLimit(limit+50)}>{t("impact.more")}</button>}
      <p className="muted small">{t("impact.revit")}</p>
    </section>
    {selected && <Dialog title={t("impact.details")+" · "+stamp} onClose={()=>setSelected(undefined)} wide>
      <div className="impact-detail">
        <h2>{selected.name || selected.ifcClass}</h2>
        <div>{selected.ifcClass} · {selected.guid}</div>
        <p>{t(`impact.${selected.kind}`)} · {scope(selected,group)}</p>
        <b>{description(selected)}</b>
        {!selected.ambiguous && <>
          <table><thead><tr><th>{t("impact.metric")}</th><th>V{from.version}</th><th>V{to.version}</th></tr></thead>
            <tbody>
              {selected.changes.map((ch,i)=>ch.from===null && ch.to===null ? null :
                <tr key={i}><td title={ch.prop}>{property(ch.prop)}</td><td>{ch.from ?? "—"}</td><td>{ch.to ?? "—"}</td></tr>)}
              {metrics.map(k=>k==="count" ? null : <tr key={k}><td>{t(`impact.${k}`)}</td>
                {[selected.before,selected.after].map((s,i)=><td key={i}>{s?.[k]==null ? "—" : number.format(s[k])}</td>)}</tr>)}
            </tbody>
          </table>
          <Link className="btn primary" to={link(selected)!}>{t("scan.open3d")}</Link>
        </>}
      </div>
    </Dialog>}
  </>;
}

function Quantities({totals}:{totals:ModelImpactTotal[]}) {
  const { t,i18n }=useTranslation("coordination");
  const [key,setKey]=useState<Metric>("volume");
  const fmt=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
  return <section className="card impact-totals">
    <div className="row wrap">
      <h2 className="spacer">{t("impact.quantity")}</h2>
      <select aria-label={t("impact.metric")} value={key} onChange={e=>setKey(e.target.value as Metric)}>
        {metrics.map(k=><option key={k} value={k}>{t(`impact.${k}`)}</option>)}
      </select>
    </div>
    <div className="impact-scroll">
      <table><thead><tr>
        <th>{t("scan.discipline")}</th><th>{t("impact.floor")}</th>
        <th>{t("impact.before")}</th><th>{t("impact.after")}</th><th>{t("impact.delta")}</th>
        <th>{t("impact.coverage")}</th>
      </tr></thead><tbody>
        {totals.map((g,i)=>{
          const [a,b,delta]=measurements(g.before,g.after,key);
          return <tr key={i}>
            <td>{t(`scan.${g.discipline}`)}</td><td>{g.storey ?? t("impact.noFloor")}</td>
            <td>{a===null ? "—" : fmt.format(a)}</td><td>{b===null ? "—" : fmt.format(b)}</td>
            <td><b>{delta===null ? "—" : (delta>0 ? "+" : "")+fmt.format(delta)}</b></td>
            <td>{covered(g.before,key)} → {covered(g.after,key)}</td>
          </tr>;
        })}
      </tbody></table>
    </div>
    <span className="muted small">{t("impact.basis")}</span>
  </section>;
}
