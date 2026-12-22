import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { ReviewSummaryDto, ReviewDetailDto, WorkDetailDto } from "@sitekeep/shared";
import { useProject } from "../../app/context/project";
import { formatDate } from "../../shared/api/api";
import { label } from "../../i18n";
import { sheetFor, type ReportSection } from "./report";
import "./report.css";

type Props = ReportSection & {info?: string; wide?: boolean; compact?: boolean; paperClassName?:string; signatures?:[string,string]; printNumber?:(value:number)=>string; heading?:string; sections?:ReportSection[] | (()=>ReportSection[])};
export function Report({title,headers,rows,info,wide,compact,printRows,widths,paperClassName,signatures,printNumber,heading,sections=[]}: Props) {
  const {t}=useTranslation("works",{keyPrefix:"nni"});
  const project=useProject();
  const [open,setOpen]=useState(false);
  const [error,setError]=useState(false);
  const [saving,setSaving]=useState(false);
  const stamp=project.code+" · "+project.name;
  // Large IFC exports can contain two rows of measurements per element.
  // Allocate the extra sheets only when exporting or opening the print preview.
  const resolveSections=()=>typeof sections==="function" ? sections() : sections;
  const printing=useMemo(()=>open ? resolveSections() : [],[open,sections]);
  async function excel() {
    setSaving(true);
    setError(false);
    try {
      const bytes=await sheetFor(title,[stamp,info].filter(Boolean).join(" · "),headers,rows,resolveSections());
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      link.download="NNI-CDE-"+project.code+"-"+new Date().toISOString().slice(0,10)+".xlsx";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch { setError(true); }
    finally { setSaving(false); }
  }
  return <>
    <button type="button" className="small" disabled={saving} onClick={()=>void excel()}>{t("exportBook")}</button>
    <button type="button" className="small" onClick={()=>setOpen(true)}>{t("print")}</button>
    {error && <span role="alert">{t("exportError")}</span>}
    {open && createPortal(<div className="nni-print" role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={e=>{if(e.key==="Escape")setOpen(false);}}>
      <div className={["nni-paper",compact && "nni-compact",paperClassName].filter(Boolean).join(" ")}>
        <div className="row nni-print-controls">
          <button autoFocus className="primary" onClick={()=>window.print()}>{t("print")}</button>
          <button onClick={()=>setOpen(false)}>{t("cancelCli")}</button>
        </div>
        <header><strong>NNI-CDE</strong> · {stamp}</header>
        {heading&&<div className="nni-heading">{heading}</div>}
        <h2>{title}</h2>
        {info && <p>{info}</p>}
        {[{title,headers,rows,printRows,widths},...printing].map(({title,headers,rows,printRows,widths},idx)=>
          <section key={idx}>
            {idx>0 && <h2>{title}</h2>}
            <table className={wide?"nni-wide":""}>
              {widths && <colgroup>{widths.map((w,i) => <col key={i} style={{width: w+"%"}} />)}</colgroup>}
              <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
              <tbody>{(printRows ?? rows).map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{printNumber&&typeof c==="number"?printNumber(c):c}</td>)}</tr>)}</tbody>
            </table>
          </section>)}
        <footer><b>{signatures?.[0]??t("prepared")}</b><b>{signatures?.[1]??t("verified")}</b></footer>
      </div>
    </div>,document.body)}
  </>;
}

export function RegisterExport({items}:{items:ReviewSummaryDto[]}) {
  const {t}=useTranslation("works",{keyPrefix:"nni"});
  return <Report wide title={t("register")}
    headers={[t("no"),t("subject"),t("workflow"),t("statusLabel"),t("step"),t("due"),t("countFiles"),t("author"),t("issued")]}
    rows={items.map(r=>[r.code??"#"+r.number,r.name,r.templateName,t(r.status)+(r.status==="running" && r.overdue?" · "+t("overdue"):""),
      r.status==="running"?r.stepName??"":"",r.status==="running" && r.stepDueAt?formatDate(r.stepDueAt):"",r.fileCount,r.startedByName??"",formatDate(r.createdAt)])}/>;
}

export function ReviewExport({item:r}:{item:ReviewDetailDto}) {
  const {t}=useTranslation("works",{keyPrefix:"nni"});
  const info=[r.templateName,t(r.status),r.startedByName,formatDate(r.createdAt)].filter(Boolean).join(" · ");
  return <Report title={(r.code??"#"+r.number)+" · "+r.name} info={[info,r.note].filter(Boolean).join("\n\n")}
    headers={[t("subject"),t("statusLabel"),t("feedback")]} rows={r.files.map(f=>[
      f.fileName+" · V"+f.version, f.finalStatus?label("outcome",f.finalStatus):t(r.status),
      r.marks.filter(m=>m.reviewFileId===f.id).map(m=>[m.userName,formatDate(m.at),m.label??label("outcome",m.outcome),m.comment].filter(Boolean).join(" · ")).join("\n")])}/>;
}

export function TransmittalExport({item:w}:{item:WorkDetailDto}) {
  const {t}=useTranslation("works",{keyPrefix:"nni"});
  const recipients=w.toCompanyIds.map(id=>w.names[id]).filter(Boolean).join(", ");
  const receipt=w.receipts.map(r=>[r.companyName,r.receivedByName,formatDate(r.receivedAt)].filter(Boolean).join(" · ")).join("\n");
  const info=[w.title+" · "+w.statusLabel+" · "+formatDate(w.sentAt??w.createdAt),
    t("sender")+" · "+(w.fromCompanyId?w.names[w.fromCompanyId]??"—":w.createdByName??"—"),
    t("recipient")+" · "+recipients, t("ack")+" · "+(receipt||"—")].join("\n");
  return <Report title={t("transmittal")+" · "+w.number} info={info}
    headers={[t("subject"),t("revision"),t("statusLabel")]}
    rows={w.links.map(({target:f})=>f.missing?[t("missingFile"),"",""]:[f.label+(f.version?" · V"+f.version:""),f.revision??"",f.status??""])}/>;
}
