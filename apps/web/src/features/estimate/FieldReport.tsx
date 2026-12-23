import {useTranslation} from "react-i18next";
import {fieldFinance,remainingFieldQuantity,type ExecutionView,type FieldEntry} from "@sitekeep/shared";
import {Report} from "../nni/ReportActions";
import {formatDay,formatDate,formatNumber} from "../../shared/lib/format";
import {tr,costLabel} from "./labels";
import {money} from "./calculate";
import type {InspectionSource} from "./field-tools";

export function FieldReport({view:v,site}:{view:ExecutionView;site:InspectionSource}){
  const {t}=useTranslation("coordination",{keyPrefix:"execution"});
  const c=v.contract;
  const {t:r}=useTranslation("coordination",{keyPrefix:"financeRegister"});
  const {t:qa}=useTranslation("coordination",{keyPrefix:"siteField"});
  const f=fieldFinance(v);
  const refs=new Map(v.finance?.map(e=>[e.id,e.code]));
  const byId=new Map(v.lines.map(l=>[l.id,l]));
  const docs=new Map(v.entries.map(r=>[r.id,r.code]));
  const groups=new Map(c.content.scopes.map(g=>[g.id,g.name]));
  const kind=(e:FieldEntry)=>t(e.kind==="payment"?"receipt":e.kind==="variation"?"variation":"acceptance");
  const approved=v.entries.filter(e=>e.status==="approved");
  const inspections=()=>{
    const byInspection=new Map(site.refs?.map(r=>[r.id,r]));
    const rows=v.entries.flatMap(e=>e.kind!=="certificate"?[]:(e.inspectionIds??[]).map(id=>{
      const ref=byInspection.get(id);
      const name=e.code+" · "+t(e.status);
      return ref?[name,ref.kind.toUpperCase(),ref.code,ref.title,formatDay(ref.date),qa(ref.accepted?"accepted":"held")]:
        [name,"—","—","—","—",qa("unavailable")];
    }));
    return rows.length?[{title:qa("title"),headers:[t("acceptance"),tr("category"),tr("code"),costLabel("title"),tr("date"),costLabel("state")],rows}]:[];
  };
  const detail=(mode:"variation"|"certificate")=>({
    title:t(mode==="variation"?"variationItems":"acceptedItems"),
    headers:[t("history"),tr("date"),tr("section"),tr("code"),tr("workName"),tr("unitShort"),tr("quantity"),tr("unitPrice")],
    rows:approved.flatMap(e=>{
      if(e.kind!==mode)return [];
      const lines=e.kind==="certificate"?e.quantities:[...e.changes,...e.additions];
      return lines.map(q=>{
        const line=byId.get(q.id)!;
        return [e.code,formatDay(e.date),groups.get(line.group)??"",line.code,line.name,line.unit,q.quantity,line.rate];
      });
    })
  });
  return <Report wide compact printNumber={n=>formatNumber(n,{maximumFractionDigits:15})} title={t("track")+" · #"+c.number+" · "+c.title}
    info={[c.content.party,t("revision")+" "+v.revision,t("revised")+" "+money(v.revised)+" đ"].filter(Boolean).join(" · ")}
    headers={[t("totalPeriod"),tr("valueVnd")]}
    rows={[[t("budgetTab"),v.budget??t("unset")],[t("original"),c.total],[t("variations"),v.revised-c.total],
      [t("revised"),v.revised],[t("certified"),v.certified],[t("paid"),v.paid],[r("advance"),f.advances],
      [r("refund"),f.refunds],[r("recovery"),f.recovered],[r("outstandingAdvance"),f.outstandingAdvance],
      [r("retention"),f.retention],[r("release"),f.released],[r("retained"),f.retained],[r("deduction"),f.deductions],
      [r("tax"),f.tax],[t("cashPaid"),f.cashPaid],[t("balance"),f.due]]}
    sections={()=>[
      {title:t("basis"),headers:[tr("section"),tr("code"),tr("workName"),tr("unitShort"),t("contractQty"),t("updatedQty"),t("certified"),t("remainingQty"),tr("unitPrice")],
        rows:v.lines.map(l=>[groups.get(l.group)??"",l.code,l.name,l.unit,l.original,l.quantity,l.accepted,remainingFieldQuantity(l),l.rate])},
      {title:t("history"),headers:[tr("category"),tr("code"),costLabel("title"),tr("date"),t("periodTitle"),costLabel("state"),tr("valueVnd"),t("decision"),t("when"),tr("note")],
        rows:v.entries.map(e=>[kind(e),e.code,e.title,formatDay(e.date),e.kind==="payment"?docs.get(e.certificateId)??"":
          e.kind==="certificate"?formatDay(e.start)+" – "+formatDay(e.end):"",t(e.status),e.value??"—",e.decidedBy??"",
          e.decidedAt?formatDate(e.decidedAt):"",[e.note,e.reason].filter(Boolean).join(" · ")])},
      detail("variation"),detail("certificate"),...inspections(),
      {title:t("budgetTab"),headers:[tr("date"),tr("valueVnd"),costLabel("updatedBy"),t("evidence")],
        rows:v.budgets.map(b=>[formatDate(b.at),b.amount??t("unset"),b.by,b.note])},
      ...(v.finance?.length?[{title:t("finance"),headers:[tr("category"),tr("code"),costLabel("title"),tr("date"),
        t("periodTitle"),costLabel("state"),tr("valueVnd"),t("decision"),t("when"),tr("note")],
        rows:v.finance.map(e=>[r(e.kind),e.code,e.title,formatDay(e.date),e.kind==="request"?docs.get(e.certificateId)??"":
          e.kind==="release"?refs.get(e.requestId)??"":"",t(e.status),e.value??"—",e.decidedBy??"",
          e.decidedAt?formatDate(e.decidedAt):"",[e.note,e.reason].filter(Boolean).join(" · ")])},
        {title:r("request"),headers:[tr("code"),costLabel("state"),r("contractNo"),r("previousPaid"),r("recovery"),
          r("retention"),r("deduction"),r("tax"),r("vat"),r("variationValue"),r("net")],
          rows:v.finance.flatMap(e=>e.kind==="request"?[[e.code,t(e.status),e.contractNo,e.snapshot?.previousPaid??"—",
            e.recovery,e.retention,e.deduction,e.tax,e.vat??"—",e.variationValue??"—",e.value??"—"]]:[])}]:[]),
    ]}/>;
}
