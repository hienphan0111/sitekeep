import {useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import type {SiteCommand,SiteIssue,SiteView} from "@sitekeep/shared";
import {ApiError,get,post,put} from "../../shared/api/client";
import {useLoad,useProject} from "../../app/context/project";
import {Editor} from "../estimate/Controls";
import {tr} from "../estimate/labels";
import {Inspections} from "./Inspections";
import {NonConformances} from "./NonConformances";
import {Dashboard,SiteReport} from "./Dashboard";
import type {SiteTools} from "./tools";
import "../estimate/estimate.css";
import "../estimate/field.css";
import "./site-quality.css";

const tabs=["dashboard","itp","ir","mir","ncr"] as const;
const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteQuality"});
function Editors({view,save,close}:{view:SiteView;save:(editors:string[])=>Promise<void>;close:()=>void}){
  const {t}=useLabels();
  const [editors,set]=useState(view.editors);
  return <Editor title={t("access")} close={close} onSave={()=>save(editors)} action={t("save")}>
    <p>{t("accessHint")}</p>
    {view.candidates?.filter(c=>c.id!==view.userId).map(m=>
      <label key={m.id} className="ce-check"><input type="checkbox" checked={editors.includes(m.id)}
        onChange={e=>set(e.target.checked?[...editors,m.id]:editors.filter(id=>id!==m.id))}/>{m.name}</label>)}
  </Editor>;
}

export function SiteQualityPage(){
  const {id}=useProject();
  return <div className="page ce ce-page" style={{maxWidth:"none"}}><Board key={id} id={id}/></div>;
}

function Board({id}:{id:string}){
  const {t}=useLabels();
  const [params,set]=useSearchParams();
  const [notice,say]=useState(""),[editing,edit]=useState(false);
  const pending=useRef(new Map<string,string>()).current;
  const area=tabs.find(k=>k===params.get("panel"))??"dashboard";
  const endpoint="/projects/"+id+"/site-quality";
  const {data:view,error,setData,reload}=useLoad(async()=>{
    try{return await get<SiteView>(endpoint);}
    catch(e){
      if(e instanceof ApiError&&e.status===403)throw Error(t("permission"));
      throw e;
    }
  },[endpoint]);
  const reset=()=>{say("");setData(null);reload();};
  if(error)return <div className="ce-warning" role="alert">{error} <button onClick={reset}>{tr("retry")}</button></div>;
  if(!view)return <p role="status">{tr("loading")}</p>;
  const {revision}=view;
  const counts={itp:0,ir:0,mir:0,ncr:0};
  for(const entry of view.entries)counts[entry.kind]++;
  async function update(call:Promise<SiteView>){
    try{
      const next=await call;
      setData(next);say(t("saved")+" · "+t("revision")+" "+next.revision);
    }catch(e){
      if(e instanceof ApiError){
        if(e.status===409&&(e.body as {error?:string})?.error!=="preparing")throw Error(t("stale"));
        if(e.status===403||e.status===404)throw Error(t("permission"));
        const issue=(e.body as {details?:{issue?:SiteIssue}})?.details?.issue;
        if(issue)throw Error(t(issue==='date'?'errorDate':issue==='closed'?'errorClosed':issue));
      }
      throw e;
    }
  }
  async function send(cmd:SiteCommand){
    const photos=cmd.action==="save"&&cmd.payload.kind!=="itp"?cmd.payload.evidence.photos:cmd.action==="remedy"?cmd.photos:[];
    const attachments=photos.filter(key=>pending.has(key)).map(key=>({id:key,dataUrl:pending.get(key)}));
    await update(post<SiteView>(endpoint,{...cmd,revision,...(attachments.length?{attachments}:{})}));
    for(const key of photos)pending.delete(key);
  }
  const tools:SiteTools={id,view,pending,selected:params.get("record")??"",send,
    issue:code=>t(code==='date'?'errorDate':code==='closed'?'errorClosed':code),status:state=>t(`state_${state}` as const),open:e=>set({panel:e.kind,record:e.id})};
  return <div className="ce-field qa-page" data-testid="qa-page">
    <div className="row wrap ce-heading">
      <h1 className="spacer">{t("title")}</h1>
      <Link className="btn small" to={"/projects/"+id+"/bim4d"}>{t("timeline")} ↗</Link>
      {view.costAccess&&<Link className="btn small" to={"/projects/"+id+"/bim5d/field"}>{t("finance")} ↗</Link>}
      {view.admin&&<button className="small" onClick={()=>edit(true)}>{t("access")}</button>}
    </div>
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <div className="fe-nav spacer" role="group" aria-label={t("title")}>
          {tabs.map(key=><button key={key} aria-pressed={area===key} data-testid={"qa-tab-"+key}
            onClick={()=>{say("");set({panel:key});}}>{t(key)}{key!=="dashboard"&&<span className="qa-count">{counts[key]}</span>}</button>)}
        </div>
        <SiteReport tools={tools}/>
      </div>
      <div className="row wrap ce-tools small muted">
        <span className="spacer" role="status">{notice||t("revision")+" "+revision}</span>
        <button className="small" onClick={reset}>{tr("refresh")}</button>
      </div>
    </section>
    {area==="dashboard"?<Dashboard tools={tools} initial={params.get("version")??""}/>:
      area==="ncr"?<NonConformances tools={tools}/>:<Inspections tools={tools} mode={area}/>}
    {editing&&<Editors view={view} save={editors=>update(put<SiteView>(endpoint+"/editors",{revision,editors}))} close={()=>edit(false)}/>}
  </div>;
}
