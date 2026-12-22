import {useTranslation} from "react-i18next";
import {remainingFieldQuantity,type ExecutionView,type FieldEntry} from "@sitekeep/shared";
import {Report} from "../nni/ReportActions";
import {formatDay,formatDate} from "../../shared/lib/format";
import {tr,costLabel} from "./labels";
import {money} from "./calculate";

export function FieldReport({view:v}:{view:ExecutionView}){
  const {t}=useTranslation("coordination",{keyPrefix:"execution"});
  const c=v.contract;
  const byId=new Map(v.lines.map(l=>[l.id,l]));
  const docs=new Map(v.entries.map(r=>[r.id,r.code]));
  const groups=new Map(c.content.scopes.map(g=>[g.id,g.name]));
  const kind=(e:FieldEntry)=>t(e.kind==="payment"?"receipt":e.kind==="variation"?"variation":"acceptance");
  const approved=v.entries.filter(e=>e.status==="approved");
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
  return <Report wide compact title={t("track")+" · #"+c.number+" · "+c.title}
    info={[c.content.party,t("revision")+" "+v.revision,t("revised")+" "+money(v.revised)+" đ"].filter(Boolean).join(" · ")}
    headers={[t("totalPeriod"),tr("valueVnd")]}
    rows={[[t("budgetTab"),v.budget??t("unset")],[t("original"),c.total],[t("variations"),v.revised-c.total],
      [t("revised"),v.revised],[t("certified"),v.certified],[t("paid"),v.paid],[t("balance"),v.certified-v.paid]]}
    sections={()=>[
      {title:t("basis"),headers:[tr("section"),tr("code"),tr("workName"),tr("unitShort"),t("contractQty"),t("updatedQty"),t("certified"),t("remainingQty"),tr("unitPrice")],
        rows:v.lines.map(l=>[groups.get(l.group)??"",l.code,l.name,l.unit,l.original,l.quantity,l.accepted,remainingFieldQuantity(l),l.rate])},
      {title:t("history"),headers:[tr("category"),tr("code"),costLabel("title"),tr("date"),t("periodTitle"),costLabel("state"),tr("valueVnd"),t("decision"),t("when"),tr("note")],
        rows:v.entries.map(e=>[kind(e),e.code,e.title,formatDay(e.date),e.kind==="payment"?docs.get(e.certificateId)??"":
          e.kind==="certificate"?formatDay(e.start)+" – "+formatDay(e.end):"",t(e.status),e.value??"—",e.decidedBy??"",
          e.decidedAt?formatDate(e.decidedAt):"",[e.note,e.reason].filter(Boolean).join(" · ")])},
      detail("variation"),detail("certificate"),
      {title:t("budgetTab"),headers:[tr("date"),tr("valueVnd"),costLabel("updatedBy"),t("evidence")],
        rows:v.budgets.map(b=>[formatDate(b.at),b.amount??t("unset"),b.by,b.note])},
    ]}/>;
}
