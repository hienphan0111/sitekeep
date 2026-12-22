import {useEffect,useMemo,useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import {ViewerEngine,FOURD_COLORS,setViewerLanguage,type FourDStatus} from "@sitekeephq/bim-viewer";
import {addDays,daysBetween} from "@sitekeep/shared";
import {useProject} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {extent,groupsAt,validDate,type Task} from "./timeline";

const statuses:FourDStatus[]=["not_started","in_progress","complete","late"];

export default function Playback({version,tasks,asOf}:{version:string;tasks:Task[];asOf:string}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const [mode,setMode]=useState<"planned"|"actual">("actual");
  const [selected,setSelected]=useState(asOf);
  const [playing,setPlaying]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [speed,setSpeed]=useState(1);
  const {start,finish}=useMemo(()=>extent(tasks,asOf),[tasks,asOf]);
  const last=mode==="actual" ? asOf : finish;
  const span=daysBetween(start,last);
  const date=selected<start ? start : selected>last ? last : selected;
  const linked=tasks.reduce((n,r)=>n+r.guids.length,0);
  const groups=useMemo(()=>groupsAt(tasks,date,asOf,mode),[tasks,date,asOf,mode]);
  useEffect(()=>{
    if (!playing || !loaded) return;
    if (date>=last) {setPlaying(false);return;}
    const timeout=window.setTimeout(()=>setSelected(addDays(date,Math.min(speed,daysBetween(date,last)))),600);
    return ()=>window.clearTimeout(timeout);
  },[playing,loaded,date,speed,last]);
  if (!linked) return <div className="card">{t("noLinks")}</div>;
  return <section className="card tl-panel">
    <div className="row wrap tl-play">
      <select aria-label={t("mode")} value={mode} onChange={e=>{setPlaying(false);setMode(e.target.value as typeof mode);}}>
        <option value="planned">{t("planned")}</option><option value="actual">{t("actual")}</option>
      </select>
      <input type="date" aria-label={t("date")} value={date} min={start} max={last} onChange={e=>{
        setPlaying(false);if (validDate(e.target.value)) setSelected(e.target.value);
      }}/>
      <button className="primary" data-testid="timeline-play" disabled={!loaded || !span}
        onClick={()=>{if (!playing && date>=last) setSelected(start);setPlaying(!playing);}}>{t(playing?"pause":"play")}</button>
      <select aria-label={t("play")} value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
        {[1,7,30].map(n=><option key={n} value={n}>{n}×</option>)}
      </select>
      <input type="range" min={0} max={span} step={1} aria-label={t("date")} value={daysBetween(start,date)}
        onChange={e=>{setPlaying(false);setSelected(addDays(start,+e.target.value));}}/>
    </div>
    <div className="row wrap tl-legend">
      {statuses.map(k=><span key={k}><i style={{background:FOURD_COLORS[k]}}/>{t(k)} · {groups[k].length}</span>)}
    </div>
    <Scene groups={groups} version={version} ready={setLoaded}/>
    <div className="small muted">{t("replayHint")}</div>
  </section>;
}

function Scene({version,groups,ready}:{version:string;groups:ReturnType<typeof groupsAt>;ready:(v:boolean)=>void}){
  const {id}=useProject();
  const {t,i18n}=useTranslation("schedule",{keyPrefix:"timeline"});
  const box=useRef<HTMLDivElement>(null);
  const [engine,setEngine]=useState<ViewerEngine|null>(null);
  const [error,setError]=useState(false);
  const [count,setCount]=useState<number|null>(null);
  const [progress,setProgress]=useState(0);
  const queue=useRef(Promise.resolve());
  useEffect(()=>{
    let disposed=false;
    let viewer:ViewerEngine|undefined;
    let loading=false;
    setViewerLanguage(i18n.language);
    void (async()=>{
      try {
        viewer=await ViewerEngine.create(box.current!);
        if (disposed) {viewer.dispose();return;}
        loading=true;
        await viewer.load(version,api.modelUrl(id,version),pct=>{if(!disposed)setProgress(Math.round(pct));});
        if (!disposed) await viewer.fit();
        if (!disposed) setEngine(viewer);
      } catch {
        if (!disposed) setError(true);
      } finally {
        if (loading && disposed) viewer?.dispose();
        loading=false;
      }
    })();
    return ()=>{
      disposed=true;ready(false);
      if (viewer && !loading) void queue.current.finally(()=>viewer?.dispose());
    };
  },[version,id,ready]);
  useEffect(()=>{
    if (!engine) return;
    let skip=false;
    // Avoid overlapping highlighter updates when scrubbing a large IFC.
    queue.current=queue.current.then(async()=>{
      if (skip) return;
      const counts=await engine.show4D(groups,true);
      if (!skip) {setCount(statuses.reduce((n,k)=>n+counts[k],0));ready(true);}
    }).catch(()=>{if (!skip) {ready(false);setError(true);}});
    return ()=>{skip=true;};
  },[engine,groups,ready]);
  return <>
    <div className="tl-scene" ref={box} data-testid="timeline-scene"/>
    <div className="row wrap">
      {error ? <span className="error" role="alert">{t("noModel3d")}</span> :
        <span className="muted small" data-testid="timeline-drawn">{count===null ? t("loading")+" "+progress+"%" : t("rendered")+" · "+count}</span>}
      <span className="spacer"/>
      <button className="small" disabled={!engine} onClick={()=>void engine?.fit().catch(()=>setError(true))}>{t("fit")}</button>
    </div>
  </>;
}
