import {lazy,Suspense,useEffect,useMemo,useState} from "react";
import {useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {todayIso} from "@sitekeep/shared";
import {useLoad,useProject} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {ApiError,get,put} from "../../shared/api/client";
import {Analysis} from "../coordination/components/CenterActions";
import {groupModels} from "../coordination/boq-report";
import {statusAt,validDate,validate,type Plan,type Task} from "./timeline";
import {TaskDialog,ImportDialog} from "./TimelineDialogs";
import {Gantt} from "./Gantt";
import {Cashflow} from "./Cashflow";
import {TimelineQuality} from "./TimelineQuality";
import "./timeline.css";

const Playback=lazy(()=>import("./Playback"));
const tabs=["gantt","playback","money","ai"] as const;

export function TimelinePage(){
  const {id}=useProject();
  return <ProjectPage key={id} id={id}/>;
}

function ProjectPage({id}:{id:string}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const {data,error,reload}=useLoad(()=>api.modelVersions(id),[id]);
  const versions=useMemo(()=>groupModels(data ?? []).flat(),[data]);
  const [params,setParams]=useSearchParams();
  const selected=params.get("version");
  const version=selected ? versions.find(m=>m.id===selected) : versions[0];
  const [tick,setTick]=useState(0);
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const canDiscard=()=>!dirty || window.confirm(t("discardAsk"));
  function refresh(){
    if (!canDiscard()) return;
    setDirty(false);
    reload();
    setTick(n=>n+1);
  }
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  return <div className="page nni-timeline" style={{maxWidth:"none"}}>
    <header className="row wrap">
      <div className="spacer"><h1>{t("title")}</h1><div className="muted">{t("intro")}</div></div>
      <button className="small" disabled={busy} onClick={refresh}>{t("refresh")}</button>
    </header>
    {error ? <p role="alert" className="error">{error}</p> : !data ? <p>{t("loading")}</p> :
      !versions.length ? <div className="card">{t("noModel")}</div> :
      <label className="tl-field">{t("model")}
        <select name="version" value={version?.id ?? ""} disabled={busy} onChange={e=>{
          if (!canDiscard()) return;
          setDirty(false);setParams({version:e.target.value});
        }}>
          {!version && <option value="" disabled>{t("choose")}</option>}
          {versions.map(v=><option key={v.id} value={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
        </select>
      </label>}
    {!error && version && <Load key={version.id+"-"+tick} id={id} version={version.id} dirty={dirty}
      setDirty={setDirty} busy={busy} setBusy={setBusy} refresh={refresh}/>}
  </div>;
}

type Props={id:string;version:string;dirty:boolean;busy:boolean;setDirty:(b:boolean)=>void;setBusy:(b:boolean)=>void;refresh:()=>void};
function Load(props:Props){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const path="/projects/"+props.id+"/timeline/"+props.version;
  const [data,setData]=useState<Plan>();
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  useEffect(()=>{
    const ac=new AbortController();
    let timer:number|undefined,tries=0;
    async function load(){
      try {
        const result=await get<Plan>(path,{signal:ac.signal});
        if (!ac.signal.aborted) setData(result);
      } catch(e) {
        if (ac.signal.aborted) return;
        if (e instanceof ApiError && e.status===409 && ++tries<=45) {
          setPending(true);timer=window.setTimeout(load,Math.min(tries*1000,5000));
        } else setError((e as Error).message);
      }
    }
    void load();
    return ()=>{ac.abort();window.clearTimeout(timer);};
  },[path]);
  if (error) return <p role="alert" className="error">{error}</p>;
  if (!data) return <p role="status">{t(pending ? "indexing" : "loading")}</p>;
  return <Workspace {...props} plan={data} path={path}/>;
}

function Workspace({id,path,version,plan,dirty,setDirty,busy,setBusy,refresh}:Props & {path:string;plan:Plan}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const [savedPlan,setSavedPlan]=useState({revision:plan.revision,tasks:plan.tasks});
  const {revision}=savedPlan;
  const [date,setDate]=useState(plan.asOf ?? todayIso());
  const asOf=validDate(date) ? date : plan.asOf ?? todayIso();
  const [tasks,setTasks]=useState(plan.tasks);
  const [tab,setTab]=useState<(typeof tabs)[number]>("gantt");
  const [editing,setEditing]=useState<number|null>(null);
  const [importing,setImporting]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  const available=useMemo(()=>new Set(plan.elements.map(e=>e.guid)),[plan.elements]);
  const report=useMemo(()=>validate(tasks,date,available),[tasks,date,available]);
  const summary=useMemo(()=>({
    count:tasks.length,
    done:tasks.filter(t=>t.progress>=100).length,
    late:tasks.filter(t=>statusAt(t,asOf,asOf,"actual")==="late").length,
    linked:tasks.reduce((n,t)=>n+t.guids.length,0),
    missing:tasks.some(t=>!t.actualStart && t.progress>0),
  }),[tasks,asOf]);
  function change(next:Task[],date:string){
    setTasks(next);setDate(date);setDirty(true);setSaved(false);setError("");
  }
  async function save(){
    if (!dirty || report || busy) return;
    setBusy(true);setError("");
    try {
      const res=await put<{revision:number}>(path,{revision,asOf,tasks});
      setSavedPlan({revision:res.revision,tasks});setDirty(false);setSaved(true);
    } catch(e) {
      setError(e instanceof ApiError && e.status===409 ? t("stale") : (e as Error).message);
    } finally {setBusy(false);}
  }
  return <>
    <div className="card row wrap tl-actions">
      <label className="tl-field">{t("asOf")}
        <input type="date" name="asOf" value={date} min="1900-01-01" max="2199-12-31" disabled={!plan.admin || busy}
          onChange={e=>change(tasks,e.target.value)}/>
      </label>
      <div className="spacer small">
        <span className="muted">{t("rev")} #{revision}</span>
        {dirty && <div className="tl-warn">{t("dirty")}</div>}
        {saved && <div className="tl-ok" role="status">{t("saved")}</div>}
      </div>
      {plan.admin && <>
        <button data-testid="timeline-import" disabled={busy} onClick={()=>setImporting(true)}>{t("import")}</button>
        <button data-testid="timeline-add" disabled={busy} onClick={()=>setEditing(-1)}>{t("new")}</button>
        {dirty && <button disabled={busy} onClick={refresh}>{t("discard")}</button>}
        <button className="primary" data-testid="timeline-save" disabled={!dirty || busy || !!report} onClick={()=>void save()}>{t("save")}</button>
      </>}
    </div>
    {report && <p role="alert" className="error">{report.code} {t(report.issue)}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <TimelineQuality id={id} version={version} plan={savedPlan}/>
    {!tasks.length ? <section className="card">
      <h2>{t("emptyPlan")}</h2>
      {plan.admin && <p className="muted">{t("getStarted")}</p>}
    </section> : <>
      <div className="tl-stats" data-testid="timeline-stats">
        <div>{t("tasks")}<strong>{summary.count}</strong></div>
        <div>{t("done")}<strong className="tl-ok">{summary.done}</strong></div>
        <div>{t("behind")}<strong className={summary.late ? "tl-late" : ""}>{summary.late}</strong></div>
        <div>{t("linked")}<strong>{summary.linked}/{available.size}</strong></div>
      </div>
      <div className="row wrap tl-tabs">
        {tabs.filter(key=>key!=="ai" || plan.admin).map(key=>
          <button key={key} data-tab={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{t(key)}</button>)}
      </div>
      {summary.missing && <div className="small tl-warn">{t("missingStart")}</div>}
      {tab==="gantt" && <Gantt tasks={tasks} asOf={asOf} edit={i=>{if(!busy)setEditing(i);}}/>}
      {tab==="playback" && <Suspense fallback={<p>{t("loading")}</p>}>
        <Playback version={version} tasks={tasks} asOf={asOf}/>
      </Suspense>}
      {tab==="money" && <Cashflow version={version} tasks={tasks} asOf={asOf}/>}
      {tab==="ai" && plan.admin && <section className="card center-review">
        <div className="small muted">{t("aiNote")}</div>
        {!dirty && <Analysis key={revision} path={path+"/review"}/>}
      </section>}
    </>}
    {editing!==null && <TaskDialog tasks={tasks} elements={plan.elements} asOf={asOf} index={editing} admin={plan.admin}
      close={()=>setEditing(null)} apply={next=>{change(next,date);setEditing(null);setTab("gantt");}}/>}
    {importing && <ImportDialog tasks={tasks} available={available} asOf={asOf}
      close={()=>setImporting(false)} apply={(next,d)=>{change(next,d);setImporting(false);setTab("gantt");}}/>}
  </>;
}
