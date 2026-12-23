import {useState} from "react";
import {useTranslation} from "react-i18next";
import {previewSite,type SiteCommand,type SiteInspection,type SiteNcr} from "@sitekeep/shared";
import {formatDay,formatDate} from "../../shared/lib/format";
import {Editor,Modal} from "../estimate/Controls";
import {EvidenceEditor,EvidenceView,PhotoEditor,PhotoView} from "./Evidence";
import {bindInspection,priorities,today,type NcrDraft,type NcrAction} from "./ncr-register";
import type {SiteTools} from "./tools";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteNcr"});
type Common={tools:SiteTools;close:()=>void};
type Review=Common&{entry:SiteNcr;mode:Exclude<NcrAction,"edit">|"details"};

function init(entry?:SiteNcr):NcrDraft{
  if(!entry)return {kind:"ncr",code:"",title:"",date:today(),location:"",inspectionId:null,
    priority:"normal",due:"",assigneeId:"",note:"",evidence:{link:null,photos:[]}};
  const {id,status,author,authorId,updatedAt,history,...payload}=entry;
  return payload;
}

export function NcrEditor({tools,close,entry,inspections}:Common&{entry?:SiteNcr;inspections:SiteInspection[]}){
  const {t}=useLabels();
  const {view}=tools;
  const [revision]=useState(view.revision);
  const [uploading,busy]=useState(false);
  const [p,set]=useState(()=>init(entry));
  const patch=(v:Partial<NcrDraft>)=>set(current=>({...current,...v}));
  const cmd:SiteCommand=entry?{action:"save",id:entry.id,payload:p}:{action:"save",payload:p};
  const complete=[p.code,p.title,p.date,p.due,p.location,p.assigneeId,p.note].every(v=>v.trim());
  const error=revision!==view.revision?"stale":complete?previewSite(view,cmd):null;
  return <Editor wide title={t(entry?"edit":"new")} action={t("save")} close={close} onSave={()=>tools.send(cmd)}
    disabled={uploading||!complete||!!error}>
    <div className="ce-grid">
      <label>{t("code")}<input required maxLength={80} data-testid="ncr-code" value={p.code} onChange={e=>patch({code:e.target.value})}/></label>
      <label>{t("date")}<input type="date" required data-testid="ncr-date" value={p.date} onChange={e=>patch({date:e.target.value})}/></label>
      <label>{t("priority")}<select data-testid="ncr-priority" value={p.priority} onChange={e=>patch({priority:e.target.value as NcrDraft["priority"]})}>
        {priorities.map(k=><option key={k} value={k}>{t(k)}</option>)}
      </select></label>
    </div>
    <label>{t("title")}<input required maxLength={250} data-testid="ncr-title" value={p.title} onChange={e=>patch({title:e.target.value})}/></label>
    <label>{t("inspection")}<select data-testid="ncr-inspection" value={p.inspectionId??""}
      onChange={ev=>set(bindInspection(p,inspections.find(i=>i.id===ev.target.value)))}>
      <option value="">{t("none")}</option>
      {inspections.map(i=><option value={i.id} key={i.id}>{i.kind.toUpperCase()} · {i.code} · {i.title} · {tools.status(i.status)}</option>)}
    </select><small className="muted">{t("prefill")}</small></label>
    <div className="ce-grid">
      <label>{t("location")}<input required maxLength={250} data-testid="ncr-location" value={p.location} onChange={e=>patch({location:e.target.value})}/></label>
      <label>{t("assignee")}<select required data-testid="ncr-assignee" value={p.assigneeId} onChange={e=>patch({assigneeId:e.target.value})}>
        <option value="">{t("choose")}</option>
        {p.assigneeId&&!view.members.some(m=>m.id===p.assigneeId)&&<option disabled value={p.assigneeId}>{t("inactive")}</option>}
        {view.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      <label>{t("due")}<input type="date" required min={p.date} data-testid="ncr-due" value={p.due} onChange={e=>patch({due:e.target.value})}/></label>
    </div>
    <label>{t("note")}<textarea required rows={3} maxLength={2000} data-testid="ncr-note" value={p.note} onChange={e=>patch({note:e.target.value})}/></label>
    <EvidenceEditor tools={tools} onBusy={busy} value={p.evidence} onChange={evidence=>patch({evidence})}/>
    {!complete&&<p className="muted">{t("required")}</p>}
    {error&&<div role="alert" className="ce-warning">{tools.issue(error)}</div>}
  </Editor>;
}

export function NcrReview({mode,tools,close,entry:e}:Review){
  const {t}=useLabels();
  const {view}=tools;
  const [revision]=useState(view.revision);
  const [uploading,busy]=useState(false);
  const [note,write]=useState(""),[photos,attach]=useState<string[]>([]),[confirmed,confirm]=useState(false);
  const source=view.entries.find(i=>i.id===e.inspectionId);
  const name=view.members.find(m=>m.id===e.assigneeId)?.name??t("inactive");
  const title=t(mode)+" · "+e.code;
  const body=<>
    <h3>{e.title}</h3>
    <div className="fc-summary">
      <span>{tools.status(e.status)} · {t(e.priority)}</span>
      <span>{e.location}</span>
      <span>{e.author} · {formatDay(e.date)}</span>
      <span>{t("assignee")} · <b>{name}</b></span>
      <span>{t("due")} · <b>{formatDay(e.due)}</b></span>
    </div>
    {source&&(mode==="details"?<button type="button" onClick={()=>{close();tools.open(source);}}>{source.code} · {source.title}</button>
      :<p>{source.code} · {source.title}</p>)}
    <p className="ncr-note">{e.note}</p>
    <EvidenceView tools={tools} value={e.evidence}/>
    <h3>{t("history")}</h3>
    <ol className="ncr-history">{e.history.map((event,i)=><li key={i}>
      <b>{t(`events.${event.action}` as const)}</b> · {event.by} · {formatDate(event.at)}
      {event.note&&<p className="ncr-note">{event.note}</p>}
      {!!event.photos.length&&<PhotoView tools={tools} value={event.photos}/>}
    </li>)}</ol>
  </>;
  if(mode==="details")return <Modal wide title={title} close={close}><div className="ce-body">{body}</div></Modal>;
  const cmd:SiteCommand=mode==="submit"?{action:mode,id:e.id}:mode==="remedy"?{action:mode,id:e.id,note,photos}:{action:mode,id:e.id,note};
  const complete=mode==="submit"||!!note.trim();
  const error=revision!==view.revision?"stale":complete?previewSite(view,cmd):null;
  return <Editor wide title={title} action={t(mode)} close={close} onSave={()=>tools.send(cmd)}
    disabled={uploading||!!error||!complete||(mode!=="remedy"&&!confirmed)}>
    {body}
    {mode!=="submit"&&<label>{t(`reasons.${mode}` as const)}
      <textarea required rows={3} maxLength={2000} data-testid="ncr-reason" value={note} onChange={ev=>write(ev.target.value)}/>
    </label>}
    {mode==="remedy"?<PhotoEditor tools={tools} onBusy={busy} value={photos} onChange={attach}/>:
      <label className="ce-check ce-tip"><input type="checkbox" data-testid="ncr-confirm" checked={confirmed}
        onChange={ev=>confirm(ev.target.checked)}/>{t(`confirm.${mode}` as const)}</label>}
    {error&&<div role="alert" className="ce-warning">{tools.issue(error)}</div>}
  </Editor>;
}
