import {useEffect,useMemo,useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import type {SiteEvidence,SiteLink,SiteReceipt} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {get} from "../../shared/api/client";
import {formatDay} from "../../shared/lib/format";
import {groupModels} from "../coordination/boq-report";
import {shrinkImage} from "../coordination/components/IssueFields";
import {stockElements,stockViewer} from "../estimate/supply-stock";
import {tr} from "../estimate/labels";
import type {Plan} from "../timeline/timeline";
import type {SiteTools} from "./tools";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteQuality"});
type View<T>={tools:SiteTools;value:T};
type Edit<T>=View<T>&{onChange:(value:T)=>void;onBusy?:(state:boolean)=>void};

export function PhotoView({tools,value,remove}:View<string[]>&{remove?:(i:string)=>void}){
  const {t}=useLabels();
  if(!value.length)return null;
  return <div className="qa-photos">
    {value.map((id,i)=>{
      const pending=tools.pending?.get(id);
      const src=pending??"/api/v1/projects/"+tools.id+"/site-quality/photos/"+id;
      const alt=t("photoLabel")+" "+(i+1);
      const img=<img src={src} loading="lazy" alt={alt} data-testid="qa-photo"/>;
      return <div key={id}>
        {pending?img:<a href={src} target="_blank" rel="noopener noreferrer">{img}</a>}
        {remove&&<button type="button" className="small" aria-label={t("remove")+" "+alt} onClick={()=>remove(id)}>{t("remove")}</button>}
      </div>;
    })}
  </div>;
}

// Keep compressed files in memory until the record and all photos can be committed together.
export function PhotoEditor({tools,value,onChange,onBusy}:Edit<string[]>){
  const {t}=useLabels();
  const [error,fail]=useState(false),[busy,wait]=useState(false);
  const pending=tools.pending;
  const active=useRef(true),added=useRef(new Set<string>());
  const latest=useRef({value,onChange});
  latest.current={value,onChange};
  useEffect(()=>{
    const owned=added.current;
    active.current=true;
    return ()=>{active.current=false;for(const id of owned)pending?.delete(id);};
  },[pending]);
  async function add(files:File[]){
    if(!files.length)return;
    if(!pending||files.length+value.length>6){fail(true);return;}
    fail(false);wait(true);onBusy?.(true);
    try{
      const compressed:string[]=[];
      for(const f of files){
        if(!/^image\/(jpeg|png|webp)$/.test(f.type)||f.size>32*1024*1024)throw Error();
        const data=await shrinkImage(f);
        if(!active.current)return;
        if(data.length>2796200)throw Error();
        compressed.push(data);
      }
      const keys=compressed.map(data=>{
        const id=crypto.randomUUID();
        pending.set(id,data);added.current.add(id);
        return id;
      });
      latest.current.onChange([...latest.current.value,...keys]);
    }catch{if(active.current)fail(true);}
    finally{if(active.current){wait(false);onBusy?.(false);}}
  }
  return <div className="qa-block">
    <label>{t("photoHint")}<input type="file" data-testid="qa-upload" multiple accept="image/jpeg,image/png,image/webp"
      disabled={busy||value.length>=6} onChange={e=>{void add(Array.from(e.target.files??[]));e.target.value="";}}/></label>
    {busy&&<span role="status">{tr("loading")}</span>}
    {error&&<p role="alert" className="ce-warning">{tools.issue("photo")}</p>}
    <PhotoView tools={tools} value={value} remove={busy?undefined:id=>{
      pending?.delete(id);added.current.delete(id);onChange(value.filter(p=>p!==id));fail(false);
    }}/>
  </div>;
}

function SiteLinks({tools,value:l}:View<SiteLink>){
  const {t}=useLabels();
  return <div className="qa-links">
    {l.task&&<a href={"/projects/"+tools.id+"/bim4d?version="+l.versionId} data-testid="qa-task-link" target="_blank" rel="noopener noreferrer">
      {t("task")} · {l.task} · {t("revision")} {l.revision} ↗</a>}
    {l.guid&&<a href={stockViewer(tools.id,l)} data-testid="qa-viewer" target="_blank" rel="noopener noreferrer">
      {t("view3d")} · {l.guid} ↗</a>}
  </div>;
}

export function EvidenceView({tools,value}:View<SiteEvidence>){
  return <>{value.link&&<SiteLinks tools={tools} value={value.link}/>}<PhotoView tools={tools} value={value.photos}/></>;
}

function Assign({tools,value:l,onChange}:Edit<SiteLink>){
  const {t}=useLabels();
  const [search,find]=useState("");
  const {data:plan,error,reload}=useLoad(()=>get<Plan>("/projects/"+tools.id+"/timeline/"+l.versionId),[tools.id,l.versionId]);
  const task=plan?.tasks.find(a=>a.code===l.task);
  const {options,limited}=useMemo(()=>{
    const ids=task?new Set(task.guids):null;
    return stockElements((plan?.elements??[]).filter(e=>!ids||ids.has(e.guid)),search,l.guid);
  },[task,plan,search,l.guid]);
  if(error)return <div className="ce-warning" role="alert">{error} <button type="button" onClick={reload}>{tr("retry")}</button></div>;
  if(!plan)return <p role="status">{tr("loading")}</p>;
  const invalid=!!(l.guid&&!options.some(e=>e.guid===l.guid)||l.task&&!task);
  const stale=l.task&&plan.revision!==l.revision;
  return <>
    <label>{t("task")}<select data-testid="qa-task" value={l.task} onChange={ev=>{
      const code=ev.target.value;
      const work=plan.tasks.find(a=>a.code===code);
      onChange({...l,task:code,guid:work&&!work.guids.includes(l.guid)?"":l.guid,revision:plan.revision});
      find("");
    }}>
      <option value="">{t("noTask")}</option>
      {l.task&&!task&&<option disabled value={l.task}>{l.task}</option>}
      {plan.tasks.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name} · {a.progress}%</option>)}
    </select></label>
    <label>{t("elementFilter")}<input type="search" value={search} onChange={ev=>find(ev.target.value)}/></label>
    <label>{t("element")}<select data-testid="qa-guid" value={l.guid}
      onChange={ev=>onChange({...l,guid:ev.target.value,revision:plan.revision})}>
      <option value="">{t("noElement")}</option>
      {l.guid&&!options.some(e=>e.guid===l.guid)&&<option disabled value={l.guid}>{l.guid}</option>}
      {options.map(e=><option key={e.guid} value={e.guid}>{[e.storey,e.name,e.ifcClass,e.guid].filter(Boolean).join(" · ")}</option>)}
    </select></label>
    {limited&&<p className="muted">{t("limited")}</p>}
    {invalid||(!l.guid&&!l.task)?<div className="ce-warning">{t("model")}</div>:stale&&
      <div className="ce-warning">{t("stale")} <button type="button" onClick={()=>onChange({...l,revision:plan.revision})}>{t("relink")}</button></div>}
    <SiteLinks tools={tools} value={l}/>
  </>;
}

export function EvidenceEditor({tools,value,onChange,onBusy}:Edit<SiteEvidence>){
  const {t}=useLabels();
  const {data,error,reload}=useLoad(()=>api.modelVersions(tools.id),[tools.id]);
  const versions=useMemo(()=>groupModels(data??[]).flat(),[data]);
  const current=value.link;
  const patch=(link:SiteLink|null)=>onChange({...value,link});
  return <div className="qa-block">
    <label>{t("version")}<select data-testid="qa-version" value={current?.versionId??""} onChange={ev=>
      patch(ev.target.value?{versionId:ev.target.value,task:"",guid:"",revision:0}:null)}>
      <option value="">{t("none")}</option>
      {current&&!versions.some(v=>v.id===current.versionId)&&<option disabled value={current.versionId}>{current.versionId}</option>}
      {versions.map(v=><option key={v.id} value={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
    </select></label>
    {error&&<p className="ce-warning">{error} <button type="button" onClick={reload}>{tr("retry")}</button></p>}
    {current&&<Assign tools={tools} key={current.versionId} value={current} onChange={patch}/>}
    <PhotoEditor tools={tools} value={value.photos} onBusy={onBusy} onChange={photos=>onChange({...value,photos})}/>
  </div>;
}

function useReceipts({id,view}:SiteTools){
  return useLoad(()=>view.costAccess?get<SiteReceipt[]>("/projects/"+id+"/site-quality/receipts"):Promise.resolve([]),[id,view.costAccess]);
}
const receiptLabel=(r:SiteReceipt)=>[r.code,formatDay(r.date),r.warehouse,r.material,r.quantity+" "+r.unit,r.supplier].join(" · ");
export function ReceiptPicker({tools,value,onChange}:View<string|null>&{
  onChange:(id:string|null,info?:Pick<SiteReceipt,"material"|"supplier">)=>void
}){
  const {t}=useLabels(),{data,error,reload}=useReceipts(tools);
  if(!tools.view.costAccess)return null;
  const row=data?.find(r=>r.id===value);
  return <>
    <label>{t("receiptLabel")}<select value={value??""} data-testid="qa-receipt" onChange={e=>{
      const r=data?.find(item=>item.id===e.target.value);
      onChange(r?.id??null,r?{material:r.material,supplier:r.supplier}:undefined);
    }}>
      <option value="">{t("none")}</option>
      {value&&!row&&<option value={value} disabled>{value}</option>}
      {data?.map(r=><option key={r.id} value={r.id}>{receiptLabel(r)}</option>)}
    </select></label>
    {error&&<div className="ce-warning">{error} <button type="button" onClick={reload}>{tr("retry")}</button></div>}
  </>;
}
export function ReceiptView({tools,value}:View<string|null>){
  const {t}=useLabels(),{data,error}=useReceipts(tools);
  if(!tools.view.costAccess||!value)return null;
  const row=data?.find(r=>r.id===value);
  return <p>{t("receiptLabel")} · {row?receiptLabel(row):error??(data?t("receipt"):tr("loading"))}</p>;
}
