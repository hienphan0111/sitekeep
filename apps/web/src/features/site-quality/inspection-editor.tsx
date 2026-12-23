import {useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import {previewSite,type SiteCheck,type SiteCommand,type SitePlan,type SiteResult} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {Editor} from "../estimate/Controls";
import {EvidenceEditor,ReceiptPicker} from "./Evidence";
import {inspectionDraft,planChecks,type InspectionRecord} from "./inspection-form";
import type {SiteTools} from "./tools";

const results:SiteResult[]=["pending","pass","fail","na"];
type Props={tools:SiteTools;mode:InspectionRecord["kind"];entry?:InspectionRecord;plans:SitePlan[];close:()=>void};

export function InspectionEditor({tools,mode,entry,plans,close}:Props){
  const {t}=useTranslation("coordination",{keyPrefix:"siteInspection"});
  const [revision]=useState(tools.view.revision);
  const [draft,set]=useState(()=>inspectionDraft(mode,plans[0],entry));
  const [busy,wait]=useState(false);
  const cache=useRef(new Map<string,SiteCheck[]>());
  const plan=draft.kind!=="itp"?plans.find(p=>p.id===draft.planId):undefined;
  const cmd:SiteCommand={action:"save",payload:draft,...(entry&&{id:entry.id})};
  const issue=tools.view.revision!==revision?"stale":previewSite(tools.view,cmd);
  const title=entry?t("edit")+" · "+entry.code:t("create",{type:mode.toUpperCase()});
  const updateCheck=(index:number,patch:Partial<SiteCheck>)=>{
    if(draft.kind!=="itp")set({...draft,checks:draft.checks.map((c,i)=>i===index?{...c,...patch}:c)});
  };
  return <Editor title={title} wide close={close} disabled={busy||!!issue} onSave={()=>tools.send(cmd)} action={t("save")}>
    {entry?.status==="returned"&&<div className="ce-warning qi-copy">{t("reason")} · {entry.history.at(-1)?.note}</div>}
    <div className="ce-grid">
      <label>{t("code")}<input required data-testid="qi-code" maxLength={80} value={draft.code} onChange={e=>set({...draft,code:e.target.value})}/></label>
      <label>{t("title")}<input required data-testid="qi-title" maxLength={250} value={draft.title} onChange={e=>set({...draft,title:e.target.value})}/></label>
      <label>{t(mode==="itp"?"planDate":"date")}<input type="date" data-testid="qi-date" required min={plan?.date} value={draft.date} onChange={e=>set({...draft,date:e.target.value})}/></label>
    </div>
    {draft.kind==="itp"?<>
      <div className="ce-grid">
        <label>{t("activity")}<input data-testid="qi-activity" required maxLength={500} value={draft.activity} onChange={e=>set({...draft,activity:e.target.value})}/></label>
        <label>{t("standard")}<input data-testid="qi-standard" required maxLength={500} value={draft.standard} onChange={e=>set({...draft,standard:e.target.value})}/></label>
        <label>{t("point")}<select data-testid="qi-point" value={draft.point} onChange={e=>set({...draft,point:e.target.value as SitePlan["point"]})}>
          {(["hold","witness","review"] as const).map(s=><option key={s} value={s}>{t(s)}</option>)}
        </select></label>
      </div>
      <div className="qi-block">
        <strong>{t("criteria")} · {draft.criteria.length} / 80</strong>
        {draft.criteria.map((label,i)=><div className="qi-criterion" key={i}>
          <b>{i+1}</b>
          <input aria-label={t("criterion")+" "+(i+1)} data-testid={"qi-check-"+i} required maxLength={500} value={label}
            onChange={e=>set({...draft,criteria:draft.criteria.map((c,j)=>i===j?e.target.value:c)})}/>
          <button type="button" className="small" aria-label={t("remove")+" "+(i+1)} disabled={draft.criteria.length===1}
            onClick={()=>set({...draft,criteria:draft.criteria.filter((_,j)=>i!==j)})}>{t("remove")}</button>
        </div>)}
        <div><button type="button" data-testid="qi-add" disabled={draft.criteria.length>=80}
          onClick={()=>set({...draft,criteria:[...draft.criteria,""]})}>{t("add")}</button></div>
      </div>
    </>:<>
      <div className="qi-pair">
        <label>{t("plan")}<select data-testid="qi-plan" required value={draft.planId} onChange={e=>{
          const id=e.target.value;
          cache.current.set(draft.planId,draft.checks);
          set({...draft,planId:id,checks:cache.current.get(id)??planChecks(plans.find(p=>p.id===id))});
        }}>
          {plans.map(p=><option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}
        </select></label>
        <label>{t("location")}<input data-testid="qi-location" required maxLength={250} value={draft.location} onChange={e=>set({...draft,location:e.target.value})}/></label>
      </div>
      {plan&&<div className="ce-tip qi-copy">{formatDay(plan.date)} · {t(plan.point)} · {plan.activity} · {plan.standard}</div>}
      {draft.kind==="mir"&&<>
        <ReceiptPicker tools={tools} value={draft.receiptId} onChange={(receiptId,info)=>set({...draft,receiptId,...info})}/>
        <div className="ce-grid">
          <label>{t("material")}<input data-testid="qi-material" required maxLength={250} value={draft.material} onChange={e=>set({...draft,material:e.target.value})}/></label>
          <label>{t("supplier")}<input data-testid="qi-supplier" required maxLength={250} value={draft.supplier} onChange={e=>set({...draft,supplier:e.target.value})}/></label>
          <label>{t("batch")}<input data-testid="qi-batch" required maxLength={250} value={draft.batch} onChange={e=>set({...draft,batch:e.target.value})}/></label>
        </div>
      </>}
      <div className="qi-block">
        <strong>{t("checks")} · {draft.checks.filter(c=>c.result!=="pending").length} / {draft.checks.length}</strong>
        <small>{t("checkHint")}</small>
        {draft.checks.map((c,i)=><div className="qi-check" key={i}>
          <span className="qi-copy">{i+1}. {c.label}</span>
          <label>{t("result")}<select aria-label={t("result")+" "+(i+1)} data-testid={"qi-result-"+i} value={c.result}
            onChange={e=>updateCheck(i,{result:e.target.value as SiteResult})}>
            {results.map(s=><option key={s} value={s}>{t(s)}</option>)}
          </select></label>
          <label>{t(c.result==="na"?"naReason":"observation")}
            <input data-testid={"qi-observation-"+i} maxLength={500} value={c.note} onChange={e=>updateCheck(i,{note:e.target.value})}/>
          </label>
        </div>)}
      </div>
      <EvidenceEditor tools={tools} value={draft.evidence} onBusy={wait} onChange={evidence=>set(d=>d.kind==="itp"?d:{...d,evidence})}/>
    </>}
    <label>{t("note")}<textarea rows={2} data-testid="qi-note" maxLength={2000} value={draft.note} onChange={e=>set({...draft,note:e.target.value})}/></label>
    {issue&&<div role="status" className={issue==="invalid"?"muted":"ce-warning"}>
      {issue==="invalid"?t(mode==="itp"?"itpRequired":mode==="mir"?"mirRequired":"irRequired"):tools.issue(issue)}
    </div>}
  </Editor>;
}
