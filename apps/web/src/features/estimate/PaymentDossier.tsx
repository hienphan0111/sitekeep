import {useEffect,useRef} from "react";
import {useTranslation} from "react-i18next";
import {fieldView,addFieldQuantity,type ExecutionView} from "@sitekeep/shared";
import {Report} from "../nni/ReportActions";
import type {Table} from "../nni/report";
import {formatDay,formatDate,formatNumber} from "../../shared/lib/format";
import {money} from "./calculate";
import {tr,costLabel} from "./labels";
import {dongInWords} from "./dong-in-words";
import "./payment-dossier.css";

export function PaymentDossier({view,id,close}:{view:ExecutionView;id:string;close:()=>void}){
  const {t}=useTranslation("coordination",{keyPrefix:"paymentDossier"});
  const {t:r}=useTranslation("coordination",{keyPrefix:"financeRegister"});
  const {t:f}=useTranslation("coordination",{keyPrefix:"execution"});
  const top=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{top.current?.focus();},[]);
  const req=view.finance?.find(e=>e.id===id);
  const back=<button type="button" className="small" data-testid="dossier-back" onClick={close}>← {t("back")}</button>;
  if(req?.kind!=="request"||req.status!=="approved"||!req.snapshot||req.value===null)return back;
  const s=req.snapshot,c=view.contract;
  const index=view.entries.findIndex(e=>e.id===req.certificateId);
  const cert=view.entries[index];
  if(cert?.kind!=="certificate"||cert.status!=="approved")return back;
  const title=t("title")+" · "+req.code+" · "+formatDay(req.date);
  const claim=cert.code+" · "+formatDay(cert.start)+" – "+formatDay(cert.end);
  const party=c.content.party||t("missingParty");
  const summary:Table=[
    [t("period"),cert.value!],[t("change"),req.variationValue??t("missing")],[r("vat"),req.vat??t("missing")],
    [r("previousPaid"),s.previousPaid],[r("recovery"),req.recovery],[r("retention"),req.retention],
    [r("deduction"),req.deduction],[r("tax"),req.tax],[r("net"),req.value],[t("words"),dongInWords(req.value)]
  ];
  const refs:Table=[
    [costLabel("title"),req.title],[r("owner"),req.owner],[t("contractor"),party],
    [r("contractNo"),req.contractNo+" · "+formatDay(c.content.date)],[r("packageName"),req.packageName],
    [t("claim"),claim+" · "+formatDay(cert.date)],[r("invoice"),req.invoice||"—"],[r("basis"),req.note||"—"],
    [r("attachments"),req.attachments||"—"],[t("approver"),req.decidedBy+" · "+formatDate(req.decidedAt!)+" · "+f("revision")+" "+s.revision]
  ];
  const headers=[t("item"),t("display")];
  const sections=()=>{
    // The approval order is append-only. Later certificates or variations must
    // never affect the previous and cumulative quantities on this request.
    const period=fieldView(c,0,{entries:view.entries.slice(0,index+1),budgets:[]},false);
    const lines=new Map(period.lines.map(l=>[l.id,l]));
    const quantities=cert.quantities.map(q=>{
      const l=lines.get(q.id)!;
      return [l.code,l.name,l.unit,addFieldQuantity(l.accepted,-q.quantity),q.quantity,l.accepted,l.rate];
    });
    return [
      {title:t("contract"),headers,rows:[[f("original"),c.total],[f("variations"),s.revised-c.total],
        [f("revised"),s.revised],[f("certified"),s.certified],[r("cashPaid"),s.cashPaid],
        [r("outstandingAdvance"),s.outstandingAdvance],[r("retained"),s.retained]]},
      {title:t("works")+" · "+cert.code,headers:[tr("code"),tr("workName"),tr("unitShort"),t("prior"),t("qty"),t("total"),tr("unitPrice")],
        widths:[12,28,8,13,11,12,16],rows:quantities},
      {title:t("scope"),headers:[t("parties"),t("contents")],rows:refs,widths:[32,68]}
    ];
  };
  const sign=(k:"signClient"|"signContractor")=>t(k)+"\n("+t("signed")+")";
  const info=[t("internal"),req.owner+" · "+party,req.contractNo+" · "+req.packageName+" · "+claim,t("notes")].join("\n");
  return <section className="card ce-panel pd-sheet" data-testid="payment-dossier">
    <div className="row wrap ce-tools">
      {back}<div className="spacer"/>
      <div className="row wrap" data-testid="dossier-report">
        <Report compact paperClassName="pd-report" title={title} heading={t("heading")+"\n"+t("motto")}
          info={info} headers={headers} rows={summary} sections={sections} signatures={[sign("signClient"),sign("signContractor")]}
          printNumber={n=>formatNumber(n,{maximumFractionDigits:15})}/>
      </div>
    </div>
    <h2 tabIndex={-1} ref={top}>{title}</h2>
    <p>{req.contractNo} · {req.packageName} · {claim}</p>
    <p className="ce-tip">{t("internal")} {t("notes")}</p>
    <div className="pd-groups">{[summary,refs].map((rows,i)=><div key={i}>
      <h3>{i?t("scope"):t("title")}</h3>
      <dl>{rows.map(([key,value],j)=><div key={j} className={key===r("net")?"pd-net":""}>
        <dt>{key}</dt><dd>{typeof value==="number"?money(value)+" đ":value}</dd>
      </div>)}</dl>
    </div>)}</div>
  </section>;
}
