import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { IssuePriority, QualityFinding, QualityRun } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { api,formatDay } from "../../../shared/api/api";
import { post, put } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui/Dialog";
import { useLabel } from "../../../i18n";
import { Analysis } from "./CenterActions";

const runPath = (pid:string,r:QualityRun)=>`/projects/${pid}/model-quality/runs/${r.runId}`;

function ModelLink({report,items}:{report:QualityRun;items:QualityFinding[]}) {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const ids = [...new Set(items.filter(i=>i.locatable).map(i=>i.guid))];
  if (!ids.length) return null;
  const query = new URLSearchParams({v:report.versionId,select:ids.join(",")});
  return <Link className="btn small qa-view" target="_blank" rel="noopener"
    to={`/projects/${project.id}/viewer?${query}`}>{t(items.length===1 ? "scan.open3d" : "followup.all3d")}</Link>;
}

function Linked({report,item}:{report:QualityRun;item:QualityFinding}) {
  const project = useProject();
  const label = useLabel();
  const link = report.links[item.key];
  if (!link) return null;
  return <Link className="qa-linked" to={`/projects/${project.id}/issues/${link.id}`}>
    #{link.number} · {label("issueStatus",link.status)}{link.dueDate && " · "+formatDay(link.dueDate.slice(0,10))}
  </Link>;
}

type Action = { kind:"assign"; indices:number[] } | { kind:"track" } | { kind:"ai"; index:number };
type Controls = { report:QualityRun; open(action:Action):void };

export function FindingActions({ report,open,index }:Controls & {index:number}) {
  const { t } = useTranslation("coordination");
  const item = report.issues[index]!;
  return <div className="row wrap qa-actions">
    <ModelLink report={report} items={[item]}/>
    <Linked report={report} item={item}/>
    {report.links[item.key]?.status==="closed" && <small>{t("followup.recur")}</small>}
    {!report.links[item.key] && report.current && <button className="small qa-assign" onClick={()=>open({kind:"assign",indices:[index]})}>{t("followup.assign")}</button>}
    <button className="small qa-ai" onClick={()=>open({kind:"ai",index})}>{t("scan.analysis")}</button>
  </div>;
}

export function FollowupTools({report:r,open,indices,admin}:Controls & {indices:number[];admin:boolean}) {
  const {t}=useTranslation("coordination");
  const unlinked = indices.filter(i=>!r.links[r.issues[i]!.key]).slice(0,50);
  const delta = r.comparison;
  return <div className="qa-tools">
    <div className="row wrap">
      {admin && r.current && <button className="small qa-track" onClick={()=>open({kind:"track"})}>{t("followup.settings")}</button>}
      {r.tracking.watching && <span className="badge info">{t("scan.tracked")}</span>}
      {r.tracking.assignment && !r.paused && <span className="badge ok">{t("followup.autoOn")}</span>}
      {r.current && unlinked.length>0 && <button className="primary small qa-batch" onClick={()=>open({kind:"assign",indices:unlinked})}>
        {t("followup.batch",{n:unlinked.length})}
      </button>}
      {indices.length>1 && <ModelLink report={r} items={indices.map(i=>r.issues[i]!)}/>}
    </div>
    {indices.some(i=>r.issues[i]!.locatable) && <p className="muted small">{t("followup.locate")}</p>}
    {r.paused && <p role="status">{t("followup.paused")}</p>}
    {!r.current && <p className="muted">{t("followup.latest")}</p>}
    {delta && <div className="qa-compare">
      <strong>{t("followup.compare",{base:delta.base,current:r.version})}</strong>
      <div className="row wrap">
        <span>{t("followup.fixed")} · {delta.fixed.length}</span>
        <span>{t("followup.remaining")} · {delta.remaining}</span>
        <span>{t("followup.added")} · {delta.added}</span>
        <span>{t("followup.uncertain")} · {delta.uncertain.length}</span>
      </div>
      <p className="muted small">{delta.incomplete && t("followup.partial")} {t("followup.review")}</p>
      {(["fixed","uncertain"] as const).map(key=>!!delta[key].length && <details key={key}>
        <summary>{t(`followup.${key}`)} · {delta[key].length}</summary>
        {delta[key].map((item,i)=><p key={i}>{t(`quality.${item.code}`)} · {item.detail} · {item.guid} <Linked report={r} item={item}/></p>)}
      </details>)}
    </div>}
  </div>;
}

export function QualityActionDialog({report:r,action,onClose,onSaved}:{
  report:QualityRun; action:Action; onClose():void; onSaved(message:string):void;
}) {
  const { t } = useTranslation("coordination");
  const { t:field } = useTranslation("common");
  const label = useLabel();
  const project = useProject();
  const path = runPath(project.id,r);
  const tracking = action.kind==="track";
  const config = r.tracking;
  const members = useLoad(()=>api.members(project.id),[project.id]);
  const companies = useLoad(()=>api.projectCompanies(project.id),[project.id]);
  const [companyId,setCompanyId] = useState(config.companyId ?? "");
  const [watching,setWatching] = useState(config.watching);
  const [auto,setAuto] = useState(!!config.assignment);
  const [user,setUser] = useState(config.assignment?.assigneeUserId ?? "");
  const [priority,setPriority] = useState<IssuePriority>(config.assignment?.priority ?? "normal");
  const [days,setDays] = useState(config.assignment?.days ?? 7);
  const [due,setDue] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const assigning = !tracking || (watching && auto);
  const indices = action.kind==="assign" ? action.indices : [];
  if (action.kind==="ai") {
    const finding = r.issues[action.index]!;
    return <Dialog title={t("scan.analysis")} onClose={onClose} wide>
      <div className="center-review">
        <b>{t(`quality.${finding.code}`)} · {finding.detail}</b>
        <p>{[finding.kind,finding.guid].filter(Boolean).join(" · ")}</p>
        <Analysis path={path+"/findings/"+action.index}/>
      </div>
    </Dialog>;
  }
  async function submit() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (tracking) {
        await put(path+"/track",{companyId:companyId || null,watching,assignment:assigning ? {assigneeUserId:user,priority,days} : null});
        onSaved(t("followup.saved"));
      } else {
        const result = await post<{created:number}>(path+"/assign",{indices,assigneeUserId:user,priority,dueDate:due});
        onSaved(t("followup.created",{n:result.created}));
      }
    } catch(e) { setError((e as Error).message); setBusy(false); }
  }
  const active = members.data?.filter(m=>!m.pending) ?? [];
  return <Dialog title={t(tracking ? "followup.settings" : "followup.assign")} onClose={onClose}>
    <div className="qa-dialog">
      <b>{r.fileName} · V{r.version}</b>
      {tracking ? <>
        <label>{t("scan.designer")}
          <select name="designer" value={companyId} onChange={e=>setCompanyId(e.target.value)}>
            <option value="">{t("scan.noUnit")}</option>
            {companies.data?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="qa-switch"><input type="checkbox" name="watch" checked={watching} onChange={e=>{setWatching(e.target.checked);if(!e.target.checked)setAuto(false);}}/>{t("followup.watch")}</label>
        {watching && <label className="qa-switch"><input type="checkbox" name="auto" checked={auto} onChange={e=>setAuto(e.target.checked)}/>{t("followup.auto")}</label>}
        <p className="muted small">{t("followup.hint")}</p>
      </> : <div className="qa-preview">{indices.map(i=>{
        const item=r.issues[i]!;
        return <p key={i}>{t(`quality.${item.code}`)} · {item.detail}<br/><small>{item.locatable ? item.kind+" · "+item.guid : t("followup.unmapped")}</small></p>;
      })}</div>}
      {assigning && <>
        <label>{field("fields.assignee")}
          <select name="assignee" value={user} onChange={e=>setUser(e.target.value)}>
            <option value="">—</option>
            {active.map(m=><option key={m.userId} value={m.userId}>{m.name} {m.companyName}</option>)}
          </select>
        </label>
        <label>{field("fields.priority")}
          <select name="priority" value={priority} onChange={e=>setPriority(e.target.value as IssuePriority)}>
            {(["low","normal","high","critical"] as const).map(p=><option key={p} value={p}>{label("issuePriority",p)}</option>)}
          </select>
        </label>
        {tracking ? <label>{t("followup.days")}<input name="days" type="number" min={1} max={365} value={days||""} onChange={e=>setDays(Number(e.target.value))}/></label>
          : <label>{field("fields.dueDate")}<input name="due" type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>}
        <p className="muted small">{t("followup.batchHint")}</p>
      </>}
      {(error || members.error || companies.error) && <p className="error" role="alert">{error || members.error || companies.error}</p>}
      <button className="primary" disabled={busy || (assigning && (!active.some(m=>m.userId===user) ||
        (tracking ? !Number.isInteger(days) || days<1 || days>365 : !due)))} onClick={()=>void submit()}>
        {tracking ? t("followup.save") : t("followup.confirm",{n:indices.length})}
      </button>
    </div>
  </Dialog>;
}

export type QualityAction = Action;
