import {useState,type ChangeEvent} from "react";
import {useTranslation} from "react-i18next";
import {fieldHeadroom,previewFinance,type CertificateBalance,type FinanceEntry} from "@sitekeep/shared";
import {formatDate,formatDay} from "../../shared/lib/format";
import {Editor,Modal} from "./Controls";
import {money} from "./calculate";
import {costLabel} from "./labels";
import type {FieldTools} from "./field-tools";
import {InspectionLinks,siteHeld} from "./field-inspections";
import {adjustments,financeChoices,financeDraft,financeFloor,financePayload,validAmount,
  type FinanceDraft,type FinanceKind} from "./finance-register-form";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"financeRegister"});
const useCert=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});
type Props={tools:FieldTools;balances:CertificateBalance[];close:()=>void};
type EditProps=Props & {kind:FinanceKind;entry?:FinanceEntry;outstanding:number};
const today=()=>{
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};

export function FinanceEditor({tools,balances,entry,kind,outstanding,close}:EditProps){
  const {t}=useLabels();
  const {t:c}=useCert();
  const {t:field}=useTranslation("coordination",{keyPrefix:"execution"});
  const {view}=tools;
  const [revision]=useState(view.revision);
  const request=kind==="request";
  const floor=financeFloor(view.contract.content.date,view.entries,view.finance);
  const options=financeChoices(balances,kind,entry?.kind==="request"?entry.certificateId:entry?.kind==="release"?entry.requestId:"");
  const [draft,set]=useState(()=>{
    const now=today();
    const initial=financeDraft(now<floor?floor:now,entry);
    if(!entry&&options[0]){
      if(request)initial.certificateId=options[0].certificate.id;
      else initial.requestId=options[0].request?.id??"";
    }
    return initial;
  });
  const selected=options.find(b=>request?b.certificate.id===draft.certificateId:b.request?.id===draft.requestId);
  const inspectionIds=request||kind==="release"?selected?.certificate.inspectionIds:undefined;
  const noteRequired=request&&adjustments.some(name=>Number(draft[name])>0);
  const payload=financePayload(kind,draft);
  const ready=!!draft.code.trim()&&!!draft.title.trim()&&!!draft.date&&
    (request?!!draft.owner.trim()&&!!draft.contractNo.trim()&&!!draft.packageName.trim():!!draft.amount.trim());
  const preview=payload&&ready?previewFinance(view,payload,entry?.id):undefined;
  const issue=revision!==view.revision?field("stale"):
    draft.date&&draft.date<floor?tools.issue("financeDate"):
    !payload&&(request||draft.amount.trim())?(!request&&validAmount(draft.amount)?t("positive"):t("integer")):
    preview&&"error" in preview?tools.issue(preview.error):"";
  const bind=(name:keyof FinanceDraft)=>({
    "data-testid":"fin-"+(name==="certificateId"?"certificate":name),
    value:draft[name],onChange:(ev:ChangeEvent<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>)=>
      set({...draft,[name]:ev.target.value})
  });
  function amount(name:typeof adjustments[number]|"amount"|"vat"|"variationValue"){
    const raw=draft[name];
    const invalid=!!raw.trim()&&(!validAmount(raw)||(name==="amount"&&!Number(raw)));
    return <label key={name}>{t(name)}{name==="amount"&&" *"}
      <input inputMode="numeric" required={name==="amount"} maxLength={24}
        aria-invalid={invalid} placeholder={name==="vat"||name==="variationValue"?"—":"0"} {...bind(name)}/>
    </label>;
  }
  async function save(){
    if(!issue&&payload&&preview&&"value" in preview)await tools.send({action:"financeSave",id:entry?.id,payload});
  }
  return <Editor title={t(kind)} wide={request} close={close} onSave={save}
    disabled={!!issue||!preview||!("value" in preview)||siteHeld(tools.site,inspectionIds)} action={c("save")}>
    <div className="ce-tip">
      <b>#{view.contract.number} · {view.contract.title}</b> {view.contract.content.party}
      <div>{t(`${kind}Hint`)} {t("required")}</div>
    </div>
    <div className="ce-grid">
      <label>{c("payCode")} *<input required maxLength={80} {...bind("code")}/></label>
      <label>{c("title")} *<input required maxLength={250} {...bind("title")}/></label>
      <label>{t("date")} *<input required min={floor} type="date" {...bind("date")}/></label>
    </div>
    <p className="small muted">{t("earliest")} · {formatDay(floor)}. {t("integer")}</p>
    {request&&<>
      <label>{c("certificate")} *
        <select required {...bind("certificateId")}>
          {options.map(({certificate,paid})=><option key={certificate.id} value={certificate.id}>
            {certificate.code} · {certificate.title} · {formatDay(certificate.end)} · {c("paid")} {money(paid)}
          </option>)}
        </select>
      </label>
      <div className="fc-summary">
        <span>{c("certified")} · <b>{money(selected?.certificate.value)}</b></span>
        <span>{c("due")} · <b>{money(selected?.due)}</b></span>
        <span>{t("outstandingAdvance")} · <b>{money(outstanding)}</b></span>
      </div>
      <div className="ce-grid">
        {(["owner","contractNo","packageName"] as const).map(name=>
          <label key={name}>{t(name)} *<input required maxLength={250} {...bind(name)}/></label>)}
      </div>
      <div className="ce-grid fin-itemized">
        <label>{t("invoice")}<input maxLength={250} {...bind("invoice")}/></label>
        {amount("vat")}
        {amount("variationValue")}
      </div>
      <p className="small muted">{t("vatHint")}</p>
      <div className="fin-adjustments">
        <h3>{t("deduct")}</h3>
        <div className="fin-four">{adjustments.map(amount)}</div>
      </div>
    </>}
    {kind==="release"&&<label>{t("request")} *
      <select required {...bind("requestId")}>
        {options.map(b=>b.request&&<option value={b.request.id} key={b.request.id}>
          {b.request.code} · {b.certificate.code} · {b.request.title} · {money(b.retained)}
        </option>)}
      </select>
    </label>}
    <InspectionLinks site={tools.site} ids={inspectionIds}/>
    {!request&&<div className="fin-pair">
      {amount("amount")}
      <div className="ce-tip">
        {kind==="release"?t("left"):kind==="refund"?t("outstandingAdvance"):t("advanceMax")} · <b>
          {money(kind==="release"?selected?.retained:kind==="refund"?outstanding:fieldHeadroom(view))}
        </b>
      </div>
    </div>}
    <label>{noteRequired?t("basis")+" *":t("note")}
      <textarea required={noteRequired} maxLength={1500} rows={2} {...bind("note")}/>
    </label>
    {request&&<label>{t("attachments")}<textarea rows={2} maxLength={1000} {...bind("attachments")}/></label>}
    {issue?<p className="ce-warning" role="alert">{issue}</p>:preview&&"value" in preview&&
      <div className="ce-tip" role="status" data-testid="fin-preview">{t(request?"net":"amount")} · <b>{money(preview.value)}</b></div>}
  </Editor>;
}

type ReviewProps=Props & {entry:FinanceEntry;mode:"details"|"approve"|"reject"};
export function FinanceReview({tools,balances,entry:e,mode,close}:ReviewProps){
  const {t}=useLabels();
  const {t:c}=useCert();
  const {t:field}=useTranslation("coordination",{keyPrefix:"execution"});
  const {view}=tools;
  const [revision]=useState(view.revision);
  const [confirmed,confirm]=useState(false);
  const [reason,explain]=useState("");
  const approve=mode==="approve";
  const balance=balances.find(b=>e.kind==="request"?b.certificate.id===e.certificateId:
    e.kind==="release"&&b.request?.id===e.requestId);
  const held=siteHeld(tools.site,balance?.certificate.inspectionIds);
  const preview=e.status==="draft"&&mode!=="reject"?previewFinance(view,e,e.id):undefined;
  const error=revision!==view.revision?field("stale"):
    preview&&"error" in preview?tools.issue(preview.error):"";
  const value=preview&&"value" in preview?preview.value:e.kind==="request"?e.value:e.amount;
  const snapshot=e.snapshot;
  const info=<>
    <h3>{e.code} · {e.title}</h3>
    <p>{t(e.kind)} · {c(e.status)} · {formatDay(e.date)}</p>
    <p className="muted">{costLabel("updatedBy")} · {e.author} · {formatDate(e.updatedAt)}</p>
    {e.decidedAt&&<p>{c(e.status)} · {e.decidedBy} · {formatDate(e.decidedAt)}</p>}
    {e.reason&&<p className="ce-warning fin-text">{c("reason")} · {e.reason}</p>}
    {e.kind==="request"&&<>
      <dl className="fin-facts">
        {(["owner","contractNo","packageName","invoice"] as const).map(name=>
          <div key={name}><dt>{t(name)}</dt><dd>{e[name]||"—"}</dd></div>)}
        <div><dt>{c("certificate")}</dt><dd>{balance?.certificate.code}</dd></div>
        <div><dt>{c("certified")}</dt><dd>{money(balance?.certificate.value)}</dd></div>
        <div><dt>{t("previousPaid")}</dt><dd>{money(snapshot?.previousPaid??(preview?balance?.paid:null))}</dd></div>
        <div><dt>{t("vat")}</dt><dd>{money(e.vat)}</dd></div>
        <div><dt>{t("variationValue")}</dt><dd>{money(e.variationValue)}</dd></div>
      </dl>
      <h3>{t("deduct")}</h3>
      <dl className="fin-facts">
        {adjustments.map(name=><div key={name}><dt>{t(name)}</dt><dd>{money(e[name])}</dd></div>)}
      </dl>
      {e.attachments&&<p className="fin-text">{t("attachments")} · {e.attachments}</p>}
    </>}
    {e.kind==="release"&&<p>{t("request")} · {balance?.request?.code} · {balance?.certificate.code}</p>}
    <InspectionLinks site={tools.site} ids={balance?.certificate.inspectionIds}/>
    {e.note&&<p className="fin-text">{e.note}</p>}
    <div className="ce-tip">
      <b>#{view.contract.number} · {view.contract.title}</b> {view.contract.content.party}
      <div>{t(e.kind==="request"?"net":"amount")} · <b>{money(value)}</b></div>
      {approve&&<div>{t(`${e.kind}Hint`)}</div>}
    </div>
    {snapshot&&<>
      <h3>{t("snapshot")} · {field("revision")} {snapshot.revision}</h3>
      <dl className="fin-facts" data-testid="fin-snapshot">
        {(["outstandingAdvance","retained","paid","cashPaid"] as const).map(name=>
          <div key={name}><dt>{t(name)}</dt><dd>{money(snapshot[name])}</dd></div>)}
      </dl>
    </>}
    {error&&<p className="ce-warning" role="alert">{error}</p>}
  </>;
  if(mode==="details")return <Modal title={t(e.kind)} close={close} wide={e.kind==="request"}>
    <div className="ce-body">{info}</div>
  </Modal>;
  return <Editor title={c(approve?"review":"reject")} close={close} action={c(mode)} wide={e.kind==="request"}
    disabled={!view.admin||!!error||(approve?held||!confirmed:!reason.trim())}
    onSave={()=>tools.send(approve?{action:"financeApprove",id:e.id}:{action:"financeReject",id:e.id,reason:reason.trim()})}>
    {info}
    {approve?!error&&<label className="ce-check">
      <input type="checkbox" data-testid="fin-confirm" disabled={held} checked={confirmed} onChange={ev=>confirm(ev.target.checked)}/>{c("confirm")}
    </label>:<>
      <p className="ce-warning">{c("rejectHint")}</p>
      <label>{c("reason")}<textarea rows={3} data-testid="fin-reason" required maxLength={1000}
        value={reason} onChange={ev=>explain(ev.target.value)}/></label>
    </>}
  </Editor>;
}
