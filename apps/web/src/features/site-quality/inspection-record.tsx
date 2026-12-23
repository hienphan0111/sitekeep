import {useState} from "react";
import {useTranslation} from "react-i18next";
import {previewSite,type SiteCommand,type SitePlan} from "@sitekeep/shared";
import {inspectionReport} from "./inspection-report";
import {Editor,Grid,Modal} from "../estimate/Controls";
import {Report} from "../nni/ReportActions";
import {EvidenceView,ReceiptView} from "./Evidence";
import type {InspectionRecord} from "./inspection-form";
import type {SiteTools} from "./tools";

type Props={tools:SiteTools;entry:InspectionRecord;plan?:SitePlan};
export type ReviewMode="details"|"submit"|"approve"|"return";
const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteInspection"});

export function InspectionPrint(props:Props){
  const {t}=useLabels();
  const {title,headers,rows,sections}=inspectionReport(props,key=>t(key));
  return <div className="fc-actions qi-print" data-testid="qi-print">
    <Report compact paperClassName="qi-paper" title={title} info={props.tools.status(props.entry.status)} headers={headers} rows={rows}
      widths={[29,71]} sections={sections} signatures={[t("prepared"),t("verified")]}/>
  </div>;
}

function RecordBody(props:Props){
  const {tools,entry:e}=props;
  const {t}=useLabels();
  const {summary,sections}=inspectionReport(props,key=>t(key));
  return <>
    <dl className="qi-facts">{summary.map(([label,value],i)=><div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {e.kind==="mir"&&<ReceiptView tools={tools} value={e.receiptId}/>}
    {e.kind!=="itp"&&<EvidenceView tools={tools} value={e.evidence}/>}
    {sections().map(section=><div key={section.title} className="qi-block">
      <strong>{section.title}</strong>
      <Grid label={section.title} headers={section.headers}>
        {section.rows.map((cells,i)=><tr key={i}>{cells.map((cell,j)=><td key={j} className="qi-copy">{cell}</td>)}</tr>)}
      </Grid>
    </div>)}
  </>;
}

export function InspectionReview(props:Props&{action:ReviewMode;close:()=>void}){
  const {action,entry,tools,close}=props;
  const {t}=useLabels();
  const [revision]=useState(tools.view.revision);
  const [note,write]=useState(""),[confirmed,confirm]=useState(false);
  const title=t(action)+" · "+entry.code;
  if(action==="details")return <Modal title={title} close={close} wide>
    <div className="ce-body"><RecordBody {...props}/></div>
  </Modal>;
  const cmd:SiteCommand=action==="submit"?{action,id:entry.id}:{action,id:entry.id,note};
  const issue=revision!==tools.view.revision?"stale":previewSite(tools.view,cmd);
  const failed=entry.kind!=="itp"&&entry.checks.some(c=>c.result==="fail");
  return <Editor title={title} wide close={close} action={t(action)} onSave={()=>tools.send(cmd)}
    disabled={!!issue||(action!=="return"&&!confirmed)}>
    <RecordBody {...props}/>
    {action==="submit"&&failed&&<div className="ce-warning">{t("submitFailed")}</div>}
    {action!=="submit"&&<label>{t(action==="return"?"reason":"reviewNote")}
      <textarea data-testid="qi-reason" required={action==="return"} maxLength={2000} rows={2} value={note} onChange={e=>write(e.target.value)}/>
    </label>}
    {action!=="return"&&<label className="ce-check">
      <input required type="checkbox" data-testid="qi-confirm" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
      {t(action==="approve"?"confirmApproval":"confirmSubmit")}
    </label>}
    {issue&&issue!=="reason"&&<div className="ce-warning">{tools.issue(issue)}</div>}
  </Editor>;
}
