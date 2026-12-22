import {useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {useTranslation} from "react-i18next";
import {Dialog} from "../../shared/ui/Dialog";
import {codeKey,taskIssue,validate,validDate,type ElementRef,type Task} from "./timeline";
import {importPlan,PlanError,type SourcePlan} from "./import";

export function TaskDialog({tasks,asOf,index,elements,admin,apply,close}:{
  tasks:Task[];asOf:string;index:number;elements:ElementRef[];admin:boolean;apply:(tasks:Task[])=>void;close:()=>void;
}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const [draft,setDraft]=useState<Task>(tasks[index] ?? {
    code:"",name:"",start:asOf,finish:asOf,actualStart:null,actualFinish:null,progress:0,guids:[],
  });
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState<"allElements"|"chosen"|"available">(admin?"allElements":"chosen");
  const [limit,setLimit]=useState(60);
  const [error,setError]=useState("");
  const linked=useMemo(()=>{
    const map=new Map<string,string>();
    tasks.forEach((task,i)=>{if(i!==index) for(const guid of task.guids) map.set(guid,task.code);});
    return map;
  },[tasks,index]);
  const selected=useMemo(()=>new Set(draft.guids),[draft.guids]);
  const matches=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return elements.filter(e=>(filter!=="chosen" || selected.has(e.guid)) &&
      (filter!=="available" || (!linked.has(e.guid) && !selected.has(e.guid))) &&
      (!needle || [e.ifcClass,e.name,e.storey,e.guid].join(" ").toLowerCase().includes(needle)));
  },[elements,linked,selected,query,filter]);
  function patch(values:Partial<Task>){setDraft({...draft,...values});setError("");}
  function choose(rows:ElementRef[],add:boolean) {
    const guids=new Set(selected);
    for (const row of rows) if (!linked.has(row.guid)) {
      if (add) guids.add(row.guid);
      else guids.delete(row.guid);
    }
    patch({guids:[...guids]});
  }
  function submit(){
    if (!admin) return;
    const task={...draft,name:draft.name.trim(),code:draft.code.trim()};
    const issue=taskIssue(task,asOf);
    if (issue) return setError(t(issue));
    if (tasks.some((r,i)=>i!==index && codeKey(task.code)===codeKey(r.code))) return setError(t("duplicate"));
    if (linked.size+selected.size>100000 || (index<0 && tasks.length>=2000)) return setError(t("limit"));
    const next=tasks.slice();
    next[index<0 ? tasks.length : index]=task;
    apply(next);
  }
  return createPortal(<Dialog wide title={t(index<0 ? "new" : "task")} onClose={close}>
    <form className="tl-form" onSubmit={e=>{e.preventDefault();submit();}}>
      <fieldset className="tl-grid" disabled={!admin}>
        <label>{t("code")}<input required name="code" maxLength={80} value={draft.code} onChange={e=>patch({code:e.target.value})}/></label>
        <label className="tl-name">{t("name")}<input required name="name" maxLength={250} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
        {(["start","finish","actualStart","actualFinish"] as const).map(field=>
          <label key={field}>{t(field)}
            <input type="date" name={field} min="1900-01-01" max={field.startsWith("actual") ? asOf : "2199-12-31"}
              required={!field.startsWith("actual")} value={draft[field] ?? ""}
              onChange={e=>patch({[field]:e.target.value || null,...(field==="actualFinish" && e.target.value ? {progress:100} : {})})}/>
          </label>)}
        <label>{t("progress")}<input required type="number" min={0} max={100} step="any" name="progress" value={Number.isNaN(draft.progress)?"":draft.progress}
          onChange={e=>patch({progress:e.target.valueAsNumber})}/></label>
      </fieldset>
      <div>
        <b>{t("elements")} · {selected.size}/{elements.length}</b>
        <div className="small muted">{t("mappingHint")}</div>
      </div>
      <div className="row wrap tl-pick">
        <input type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={e=>{setQuery(e.target.value);setLimit(60);}}/>
        <select aria-label={t("elements")} value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);setLimit(60);}}>
          {(["allElements","chosen","available"] as const).map(k=><option key={k} value={k}>{t(k)}</option>)}
        </select>
        {admin && <>
          <button type="button" className="small" data-testid="timeline-map" onClick={()=>choose(matches,true)}>{t("pick")}</button>
          <button type="button" className="small" onClick={()=>choose(matches,false)}>{t("unpick")}</button>
        </>}
      </div>
      <div className="tl-choices">
        {matches.slice(0,limit).map(e=><label key={e.guid} className="tl-choice">
          <input type="checkbox" disabled={!admin || linked.has(e.guid)} checked={selected.has(e.guid)} onChange={event=>choose([e],event.target.checked)}/>
          <span>{[e.name,e.ifcClass,e.storey].filter(Boolean).join(" · ")}<small className="muted">{e.guid}</small></span>
          {linked.has(e.guid) && <b>{linked.get(e.guid)}</b>}
        </label>)}
        {matches.length>limit && <button type="button" onClick={()=>setLimit(limit+100)}>{t("more")}</button>}
        {!matches.length && <p className="muted">{t("noMatch")}</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {admin && index>=0 && <button type="button" className="danger" onClick={()=>{
          if (window.confirm(t("removeAsk"))) apply(tasks.filter((_,i)=>i!==index));
        }}>{t("remove")}</button>}
        <button type="button" onClick={close}>{t(admin?"cancel":"close")}</button>
        {admin && <button className="primary" data-testid="timeline-apply">{t("apply")}</button>}
      </div>
    </form>
  </Dialog>,document.body);
}

async function template(){
  const {utils,writeFile}=await import("xlsx");
  const sheet=utils.aoa_to_sheet([["WBS","Task Name","Start","Finish","Progress","Actual Start","Actual Finish","Status Date","GlobalId"],
    ["01","IFC · 01","2026-02-01","2026-02-10",50,"2026-02-02","","2026-02-07",""]]);
  sheet["!cols"]=[12,35,16,16,12,18,18,18,32].map(wch=>({wch}));
  const wb=utils.book_new();
  utils.book_append_sheet(wb,sheet,"BIM 4D");
  writeFile(wb,"NNI-CDE-4D.xlsx");
}

export function ImportDialog({tasks,asOf,available,apply,close}:{
  tasks:Task[];asOf:string;available:Set<string>;apply:(tasks:Task[],asOf:string)=>void;close:()=>void;
}){
  const {t}=useTranslation("schedule",{keyPrefix:"timeline"});
  const [source,setSource]=useState<SourcePlan>();
  const [date,setDate]=useState(asOf);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function read(file:File){
    setError("");setSource(undefined);setBusy(true);
    try {
      const draft=await importPlan(file,tasks);
      setSource(draft);setDate(draft.asOf ?? asOf);
    } catch(e){
      setError(e instanceof PlanError ? t(e.key)+(e.row ? " "+e.row : "") : t("unsupported"));
    } finally {setBusy(false);}
  }
  const issue=source && validate(source.tasks,date,available);
  return createPortal(<Dialog wide title={t("import")} onClose={close}>
    <div className="tl-form">
      <div className="small muted">{t("accepted")} {t("importHint")}</div>
      <div className="row wrap tl-pick">
        <input type="file" aria-label={t("select")} disabled={busy} accept=".xls,.xlsx,.xml" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";
          if (file) void read(file);
        }}/>
        <button onClick={()=>void template().catch(()=>setError(t("unsupported")))}>{t("template")}</button>
      </div>
      {busy && <p role="status">{t("loading")}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {source && <>
        <div className="row wrap">
          <div className="spacer">
            <b>{t("preview")} · {source.source}</b>
            <div>{t("tasks")} · {source.tasks.length}{source.ignored>0 && " · "+t("ignored")+" "+source.ignored}</div>
          </div>
          <label className="tl-field">{t("asOf")}<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        </div>
        <div className="tl-choices"><table>
          <thead><tr>{(["code","name","start","finish","progress","elements"] as const).map(k=><th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{source.tasks.map((r,i)=><tr key={i}>
            <td>{r.code}</td><td>{r.name}</td><td>{r.start}</td><td>{r.finish}</td><td>{r.progress}</td><td>{r.guids.length}</td>
          </tr>)}</tbody>
        </table></div>
        {issue && <p className="error" role="alert">{issue.code} {t(issue.issue)}</p>}
        <div className="small tl-warn">{t("warnImport")}</div>
      </>}
      <div className="dialog-actions">
        <button onClick={close}>{t("cancel")}</button>
        <button className="primary" data-testid="timeline-replace" disabled={!source || !!issue || !validDate(date)}
          onClick={()=>source && !issue && apply(source.tasks,date)}>{t("replace")}</button>
      </div>
    </div>
  </Dialog>,document.body);
}
