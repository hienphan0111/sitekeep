import { useState } from "react";
import { useTranslation } from "react-i18next";
import { disciplinePair, pairLimit, type IfcDiscipline, type IfcCheck, type IfcRoute, type IfcScanReport, type MemberDto } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { get, post, put } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";
import { useLabel } from "../../../i18n";

type Action = {key:string;indices?:number[]};
type Props = {report:IfcScanReport;people:MemberDto[];indices:number[];reload():void};

export function ClashRouting({report:r,people,indices,reload}:Props) {
  const {t}=useTranslation("coordination");
  const [action,setAction]=useState<Action>();
  const [notice,setNotice]=useState("");
  const names=new Map(people.map(m=>[m.userId,m.name]));
  const keys=new Set(r.models.flatMap((a,i)=>r.models.slice(i+1).flatMap(b=>
    pairLimit(r,a.discipline,b.discipline)===null ? [] : [disciplinePair(a.discipline,b.discipline)])));
  const groups=new Map<string,number[]>();
  for (const index of indices) {
    const p=r.pairs[index]!;
    const key=disciplinePair(r.models[p.a.model]!.discipline,r.models[p.b.model]!.discipline);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(index);
  }
  const auto=r.watching && !r.autoSourceId;
  const stats=r.dispatch;
  if (!stats && (!r.canWatch || (!r.current && !auto))) return null;
  return <section className="card clash-routing">
    <h2>{t("routing.title")}</h2>
    {stats && <p className={stats.failed?"error":""}>{t("scan.automatic")} · {stats.failed ? t("routing.failed") :
      t("routing.done",{created:stats.created,skipped:stats.skipped})} {stats.skipped>0 && t("routing.skipHint")}</p>}
    {r.canWatch && <>
      <p className="muted small">{t("routing.scope")} {!r.autoSourceId && t("routing.watchHint")}</p>
      {[...keys].map(key=>{
        const row=r.routing?.[key];
        const batch=(groups.get(key)??[]).slice(0,50);
        return <div key={key} className="row wrap route-item">
          <b>{key.split("/").map(d=>t(`scan.${d as IfcDiscipline}`)).join(" × ")}</b>
          {row && (auto || r.autoSourceId) && <span className="badge info">{t(auto?"routing.active":"routing.snapshot")} · {t(`scan.${row.discipline}`)} · {names.get(row.assigneeUserId)??"—"} · {t("routing.days",{n:row.days})}</span>}
          {r.current && !batch.length && <small>{t("routing.empty")}</small>}
          <span className="spacer"/>
          {auto && <button className="small route-edit" onClick={()=>setAction({key})}>{t(row?"routing.edit":"routing.auto")}</button>}
          {!!batch.length && r.current && <button className="primary small route-batch" onClick={()=>setAction({key,indices:batch})}>{t("routing.batch",{n:batch.length})}</button>}
        </div>;
      })}
      {notice && <p className="route-notice" role="status">{notice}</p>}
      {action && <RouteDialog report={r} people={people.filter(p=>!p.pending)} action={action} close={()=>setAction(undefined)}
        saved={text=>{setAction(undefined);setNotice(text);reload();}}/>}
    </>}
  </section>;
}

function RouteDialog({report:r,people,action,close,saved}:Pick<Props,"report"|"people"> & {
  action:Action; close():void; saved(text:string):void;
}) {
  const {t}=useTranslation("coordination");
  const {t:common}=useTranslation("common");
  const label=useLabel();
  const project=useProject();
  const {key,indices}=action;
  const existing=r.routing?.[key];
  const codes=[...new Set(key.split("/"))];
  const [discipline,setDiscipline]=useState<string>(existing?.discipline??"");
  const [user,setUser]=useState(existing?.assigneeUserId??"");
  const [priority,setPriority]=useState<IfcRoute["priority"]>(existing?.priority??"normal");
  const [days,setDays]=useState(existing?.days??7);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const valid=codes.includes(discipline) && people.some(m=>m.userId===user) && Number.isInteger(days) && days>=1 && days<=365;
  const title=indices?t("routing.batch",{n:indices.length}):t("routing.auto");
  async function submit(remove=false) {
    if (busy || (!valid && !remove)) return;
    setBusy(true);
    const route=remove?null:{discipline,assigneeUserId:user,priority,days};
    const url="/projects/"+project.id+"/ifc-scans/"+r.id;
    try {
      if (indices) {
        const result=await post<{created:number;skipped:number}>(url+"/assign",{key,route,indices});
        saved(t("routing.done",result)+(result.skipped?" "+t("routing.skipHint"):""));
      } else {
        await put(url+"/routing",{key,route});
        saved(t("routing.saved"));
      }
    } catch (e) {setError((e as Error).message);setBusy(false);}
  }
  return <Dialog title={title} onClose={close}>
    <div className="route-dialog">
      <b>{key.split("/").map(d=>t(`scan.${d as IfcDiscipline}`)).join(" × ")}</b>
      <p className="small muted">{t(indices?"routing.batchHint":"routing.ruleHint")}</p>
      {indices && <div className="route-preview">{indices.map(i=>{
        const p=r.pairs[i]!;
        return <p key={i}>#{i+1} · {p.a.name||p.a.ifcClass} × {p.b.name||p.b.ifcClass}<br/>
          <small>{[p.a,p.b].map(s=>r.models[s.model]!.fileName+" V"+r.models[s.model]!.version+" · "+s.globalId).join(" / ")}</small></p>;
      })}</div>}
      <label>{t("routing.owner")}<select name="discipline" value={discipline} onChange={e=>setDiscipline(e.target.value)}>
        <option value="">—</option>
        {codes.map(d=><option key={d} value={d}>{t(`scan.${d as IfcDiscipline}`)}</option>)}
      </select></label>
      <label>{common("fields.assignee")}<select name="assignee" value={user} onChange={e=>setUser(e.target.value)}>
        <option value="">—</option>
        {people.map(m=><option key={m.userId} value={m.userId}>{m.name} {m.companyName}</option>)}
      </select></label>
      <label>{common("fields.priority")}<select name="priority" value={priority} onChange={e=>setPriority(e.target.value as IfcRoute["priority"])}>
        {(["low","normal","high","critical"] as const).map(p=><option key={p} value={p}>{label("issuePriority",p)}</option>)}
      </select></label>
      <label>{t("followup.days")}<input type="number" name="days" min={1} max={365} value={days||""} onChange={e=>setDays(Number(e.target.value))}/></label>
      <p className="small muted">{t("scan.shared")}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row wrap">
        <button className="primary" disabled={busy||!valid} onClick={()=>void submit()}>{indices?t("followup.confirm",{n:indices.length}):t("followup.save")}</button>
        {!indices && existing && <button disabled={busy} className="route-remove" onClick={()=>void submit(true)}>{t("routing.remove")}</button>}
      </div>
    </div>
  </Dialog>;
}

export function VerifyClash({id,close}:{id:string;close():void}) {
  const {t}=useTranslation("coordination");
  const project=useProject();
  const {data,error}=useLoad(()=>get<IfcCheck>("/projects/"+project.id+"/issues/"+id+"/ifc-check"),[project.id,id]);
  return <Dialog title={t("routing.check")} onClose={close}>
    <div className="route-dialog">
      {error ? <p role="alert" className="error">{error}</p> : !data ? "…" : <>
        <strong data-check-state={data.state}>{t(`routing.${data.state}`)}</strong>
        {data.type && <p>{t(`scan.${data.type}`)} · {t("scan.threshold",{mm:data.toleranceMm})}</p>}
        {data.distanceMm!=null && <p>{data.distanceMm===0?t("scan.touch"):t(data.distanceMm<0?"scan.depth":"scan.gap",{distance:Math.abs(data.distanceMm)})}</p>}
        {data.models?.map((m,i)=><p key={i}>{m.fileName} · V{m.version}<br/>{m.globalId}</p>)}
      </>}
      <p className="small muted">{t("routing.hint")}</p>
    </div>
  </Dialog>;
}
