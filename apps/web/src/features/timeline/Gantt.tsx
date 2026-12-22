import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {daysBetween,addDays} from "@sitekeep/shared";
import {extent,statusAt,type Task} from "./timeline";

export const dmy=(iso:string)=>iso.split("-").reverse().join("/");

export function Gantt({tasks,asOf,edit}:{tasks:Task[];asOf:string;edit:(i:number)=>void}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("all");
  const [zoom,setZoom]=useState(1);
  const {start,span}=useMemo(()=>extent(tasks,asOf),[tasks,asOf]);
  const offset=(d:string)=>100*daysBetween(start,d)/span;
  const end=(d:string)=>offset(d)+100/span;
  const n=Math.min(5*zoom,span);
  const matches=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return tasks.map((row,i)=>({row,i,status:statusAt(row,asOf,asOf,"actual")})).filter(({row,status})=>
      (filter==="all" || (filter==="unlinked" ? !row.guids.length : filter===status)) &&
      (!needle || (row.code+" "+row.name).toLowerCase().includes(needle)));
  },[tasks,asOf,query,filter]);
  const position=(a:string,b:string)=>({left:offset(a)+"%",width:(end(b)-offset(a))+"%"});
  return <section className="card tl-panel">
    <div className="row wrap tl-pick">
      <input type="search" aria-label={t("filter")} placeholder={t("filter")} value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label={t("tasks")} value={filter} onChange={e=>setFilter(e.target.value)}>
        {(["all","late","in_progress","complete","not_started","unlinked"] as const).map(k=><option key={k} value={k}>{t(k)}</option>)}
      </select>
      <label>{t("zoom")} <select value={zoom} onChange={e=>setZoom(Number(e.target.value))}>
        {[1,2,4,8].map(n=><option key={n} value={n}>{n}×</option>)}
      </select></label>
      <span className="small muted">{matches.length}/{tasks.length}</span>
    </div>
    <div className="row wrap tl-legend">
      <span><i/>{t("planned")}</span><span><i className="tl-green"/>{t("actual")}</span>
      <span><i className="tl-red"/>{t("behind")}</span><span>{t("asOf")} · {dmy(asOf)}</span>
    </div>
    {!matches.length ? <p>{t("noMatch")}</p> : <div className="tl-scroll" tabIndex={0} role="region" aria-label={t("gantt")}>
      <div className="tl-gantt" style={{minWidth:(285+zoom*530)+"px"}}>
        <div className="tl-head">
          <div className="tl-label">{t("tasks")}</div>
          <div className="tl-axis">{Array.from({length:n},(_,i)=>{
            const dx=Math.floor(i*span/n);
            return <span key={i} style={{left:100*dx/span+"%"}}>{dmy(addDays(start,dx))}</span>;
          })}</div>
        </div>
        {matches.map(({row:r,status,i})=>{
          const late=status==="late";
          const finishedLate=r.actualFinish && r.actualFinish>r.finish;
          const label=finishedLate ? t("earlyFinish") : t(status);
          return <button className="tl-activity" type="button" key={i} onClick={()=>edit(i)} data-code={r.code}>
            <span className="tl-label">
              <strong>{r.code} · {r.name}</strong>
              <small>{dmy(r.start)} – {dmy(r.finish)} · {r.guids.length} IFC</small>
              <span className={late || finishedLate ? "tl-late":"muted"}>{label} · {r.progress}%</span>
            </span>
            <span className="tl-tracks" style={{backgroundSize:100/n+"% 100%"}}>
              <i className="tl-bar" style={position(r.start,r.finish)} title={dmy(r.start)+" – "+dmy(r.finish)}/>
              {(r.actualStart || r.progress>0) && <i className={"tl-bar tl-real "+(late || finishedLate ? "tl-red":"tl-green")}
                style={position(r.actualStart ?? asOf,r.actualFinish ?? asOf)}
                title={(r.actualStart ? dmy(r.actualStart)+" – " : "")+dmy(r.actualFinish ?? asOf)+" · "+r.progress+"%"}/>}
              <i className="tl-today" style={{left:"min(calc(100% - 2px), "+end(asOf)+"%)"}}/>
            </span>
          </button>;
        })}
      </div>
    </div>}
    <div className="small muted">{t("delayNote")}</div>
  </section>;
}
