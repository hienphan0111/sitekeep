import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {siteMetrics,siteAccepted,type SiteEntry} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {get} from "../../shared/api/client";
import {formatDay} from "../../shared/lib/format";
import {groupModels} from "../coordination/boq-report";
import {Grid,Pager} from "../estimate/Controls";
import {tr} from "../estimate/labels";
import {Report} from "../nni/ReportActions";
import type {ReportSection,Table} from "../nni/report";
import type {Plan} from "../timeline/timeline";
import {today} from "./ncr-register";
import type {SiteTools} from "./tools";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteQuality"});
const metrics=["itp","ir","mir","waiting","open","late","closed","accepted"] as const;
type Props={tools:SiteTools};
const held=(all:SiteEntry[],e:SiteEntry)=>(e.kind==="ir"||e.kind==="mir")&&e.status==="approved"&&!siteAccepted(all,e.id);
export function SiteReport({tools:{view,status}}:Props){
  const {t}=useLabels();
  const day=today(),m=siteMetrics(view.entries,day);
  const rows:Table=metrics.map(k=>[t(k),m[k]]);
  const sections=():ReportSection[]=>{
    const byId=new Map(view.entries.map(e=>[e.id,e.code]));
    const members=new Map(view.members.map(m=>[m.id,m.name]));
    return [{title:t("records"),headers:["QA/QC",t("code"),t("date"),t("name"),t("state"),t("source"),t("location"),t("task"),t("element"),t("photoLabel")],
      rows:view.entries.map(e=>{
        const link=e.kind!=="itp"?e.evidence.link:null;
        const source=e.kind==="itp"?null:e.kind==="ncr"?e.inspectionId:e.planId;
        return [e.kind.toUpperCase(),e.code,formatDay(e.date),e.title,held(view.entries,e)?t("held"):status(e.status),source?byId.get(source)??"":"",
          e.kind==="itp"?e.activity:e.location,link?.task??"",link?.guid??"",e.kind==="itp"?0:e.evidence.photos.length];
      })},
      {title:t("ncr"),headers:[t("code"),t("name"),t("owner"),t("due"),t("state"),t("late")],
        rows:view.entries.flatMap(e=>e.kind==="ncr"?[[e.code,e.title,members.get(e.assigneeId)??"—",formatDay(e.due),
          status(e.status),e.due<day&&(e.status==="open"||e.status==="remedied")?1:0]]:[])}];
  };
  return <div className="row wrap ce-tools" data-testid="qa-report">
    <Report wide compact title={t("title")} headers={[t("metric"),t("count")]} rows={rows} sections={sections}
      info={[formatDay(day),t("revision")+" "+view.revision,t("rule")].join(" · ")}/>
  </div>;
}

function TaskRegister({tools,version}:{tools:SiteTools;version:string}){
  const {t}=useLabels();
  const [page,go]=useState(0);
  const {data,error,reload}=useLoad(()=>get<Plan>("/projects/"+tools.id+"/timeline/"+version),[tools.id,version]);
  const entries=tools.view.entries;
  const linked=entries.flatMap(e=>e.kind!=="itp"&&e.evidence.link?.versionId===version&&e.evidence.link.task?
    [{e,link:e.evidence.link}]:[]);
  if(error)return <p className="ce-warning">{error} <button onClick={reload}>{tr("retry")}</button></p>;
  if(!data)return <p>{tr("loading")}</p>;
  const tasks=new Map(data.tasks.map(a=>[a.code,a]));
  const current=Math.min(page,Math.max(0,Math.ceil(linked.length/30)-1));
  if(!linked.length)return <p className="muted">{t("noLinked")}</p>;
  return <>
    <Grid label={t("task")} headers={[t("task"),t("progress"),t("records"),t("state"),t("revision")]}>
      {linked.slice(current*30,current*30+30).map(({e,link})=>{
        const task=tasks.get(link.task);
        const stale=!task||data.revision!==link.revision||!!(link.guid&&!task.guids.includes(link.guid));
        return <tr key={e.id} data-testid="qa-task-row">
          <td className="ce-text">{link.task} · {task?.name??"—"}</td>
          <td>{stale?"—":task.progress+"%"}</td>
          <td><button className="small" onClick={()=>tools.open(e)}>{e.code}</button></td>
          <td>{held(entries,e)?t("held"):tools.status(e.status)}</td>
          <td className={stale?"ce-warn":""}>{link.revision}{stale?" · "+t("changed"):""}</td>
        </tr>;
      })}
    </Grid>
    <Pager page={current} set={go} total={linked.length}/>
  </>;
}

function Worklist({tools,rows,title}:{tools:SiteTools;rows:SiteEntry[];title:string}){
  const {t}=useLabels();
  const [page,go]=useState(0);
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/6)-1));
  return <section className="card ce-panel">
    <h2>{title} · {rows.length}</h2>
    {!rows.length&&<p className="muted">{t("clear")}</p>}
    {rows.slice(current*6,current*6+6).map(e=>
      <button key={e.id} className="qa-item" onClick={()=>tools.open(e)}>
        <span><b>{e.code}</b> · {e.title}</span>
        <small className={e.kind==="ncr"&&e.due<today()?"ce-warn":"muted"}>
          {tools.status(e.status)} · {e.kind==="ncr"?t("due")+" "+formatDay(e.due):formatDay(e.date)}
        </small>
      </button>)}
    {rows.length>6&&<div className="row wrap ce-tools">
      <button className="small" disabled={!current} onClick={()=>go(current-1)}>{tr("previous")}</button>
      <button className="small" disabled={current*6+6>=rows.length} onClick={()=>go(current+1)}>{tr("next")}</button>
    </div>}
  </section>;
}

export function Dashboard({tools,initial}:Props&{initial:string}){
  const {t}=useLabels();
  const {entries}=tools.view,day=today(),m=siteMetrics(entries,day);
  const {data,error,reload}=useLoad(()=>api.modelVersions(tools.id),[tools.id]);
  const models=useMemo(()=>groupModels(data??[]).flat(),[data]);
  const [selected,pick]=useState(initial);
  const first=entries.find(e=>e.kind!=="itp"&&!!e.evidence.link?.task);
  const id=selected||(first&&first.kind!=="itp"?first.evidence.link?.versionId:"");
  const version=models.find(v=>v.id===id);
  const due=entries.filter(e=>e.kind==="ncr"&&(e.status==="open"||e.status==="remedied"))
    .sort((a,b)=>a.kind==="ncr"&&b.kind==="ncr"?a.due.localeCompare(b.due):0);
  const pending=entries.filter(e=>e.status==="submitted"||e.status==="remedied");
  return <>
    <div className="ce-stats">
      {(["waiting","open","late","accepted"] as const).map(k=><div key={k}>
        <span>{t(k)}</span><strong data-testid={"qa-"+k} className={m[k]&&k==="late"?"ce-warn":""}>{m[k]}</strong>
        <small>{k==="open"?t("closed")+" · "+m.closed:k==="accepted"?"IR + MIR · "+(m.ir+m.mir):formatDay(day)}</small>
      </div>)}
    </div>
    <p className="ce-tip">{entries.length?t("rule"):t("start")}</p>
    <div className="qa-columns">
      <Worklist tools={tools} rows={pending} title={t("waiting")}/>
      <Worklist tools={tools} rows={due} title={t("open")}/>
    </div>
    <section className="card ce-panel">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("byTask")}</h2>
        {version&&<Link4D id={tools.id} version={version.id}/>}
      </div>
      <label>{t("version")}<select value={version?.id??""} data-testid="qa-model-filter" onChange={ev=>pick(ev.target.value)}>
        <option value="" disabled>{t("choose")}</option>
        {models.map(v=><option key={v.id} value={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
      </select></label>
      {error?<p>{error} <button onClick={reload}>{tr("retry")}</button></p>:
        version?<TaskRegister key={version.id} tools={tools} version={version.id}/>:<p className="muted">{t("noLinked")}</p>}
    </section>
  </>;
}

function Link4D({id,version}:{id:string;version:string}){
  const {t}=useLabels();
  return <a href={"/projects/"+id+"/bim4d?version="+version}>{t("timeline")} ↗</a>;
}
