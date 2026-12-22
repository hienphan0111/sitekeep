import {useTranslation} from "react-i18next";
import {formatDay,formatDate,formatNumber} from "../../shared/lib/format";
import {Report} from "../nni/ReportActions";
import type {ReportSection,Table} from "../nni/report";
import type {SupplyTools} from "./supply-tools";
import {supplyMetrics} from "./supply-dashboard";
import {costLabel} from "./labels";

export function SupplyReport({tools,day}:{tools:SupplyTools;day:string}){
  const {t}=useTranslation("coordination",{keyPrefix:"supply"});
  const {t:c}=useTranslation("coordination",{keyPrefix:"fieldCert"});
  const {view,totals,warning}=tools;
  const m=supplyMetrics(totals,day);
  const rows:Table=[[t("budget"),totals.budget??"—"],[t("committed"),totals.committed],
    [t("variance"),m.variance??"—"],[t("paid"),totals.paid],[t("due"),m.due],
    [t("alerts"),m.alerts],[t("open"),m.open],[t("late"),m.late]];
  const info=[t("deadline")+" "+formatDay(day),t("revision")+" "+view.revision,t("estimate")+" "+view.bookRevision,"VND"].join(" · ")+"\n"+t("basis");
  const sections=():ReportSection[]=>{
    const code=new Map(view.entries.map(e=>[e.id,e.code]));
    return [
      {title:t("byParty"),headers:[t("supplier"),t("countOrders"),t("committed"),t("paid"),t("due"),t("open"),t("late")],
        rows:m.vendors.map(r=>[r.supplier,r.count,r.committed,r.paid,r.due,r.open,r.late])},
      {title:t("items"),headers:[t("item"),t("unit"),t("planned"),t("requested"),t("ordered"),t("received"),t("issued"),t("stock")],
        rows:totals.items.map(r=>[[r.input.code,r.input.name].join(" · "),r.input.unit,r.planned??"—",r.requested,r.ordered,r.received,r.issued,r.stock])},
      {title:t("costs"),headers:[t("item"),t("rate"),t("budget"),t("committed"),t("variance"),t("paid"),t("due"),t("alertsLabel")],
        rows:totals.items.map(r=>[[r.input.code,r.input.name].join(" · "),r.rate??"—",r.budget??"—",r.committed,
          r.budget===null?"—":r.committed-r.budget,r.paid,r.committed-r.paid,r.warnings.map(warning).join(" · ")])},
      {title:t("request"),headers:[t("doc"),t("item"),t("unit"),t("qty"),t("ordered"),t("revisionIFC"),t("source"),t("sourceQty"),t("usage")],
        rows:totals.requests.map(({request:r,ordered})=>[r.code,r.snapshot.input.name,r.snapshot.input.unit,r.quantity,ordered,
          r.source?.versionId??"",r.source?.code??"",r.source?.quantity??"",r.source?.usage??""])},
      {title:t("order"),headers:[t("po"),t("request"),t("supplier"),t("delivery"),t("ordered"),t("received"),t("delivered"),t("committed"),t("paid"),t("due")],
        rows:totals.orders.map(({order:o,received,paid,due})=>[o.code,code.get(o.requestId)??"",o.supplier,formatDay(o.delivery),
          o.quantity,received,o.price+o.freight,o.snapshot.value!,paid,due])},
      {title:t("stockTab"),headers:[t("warehouse"),t("po"),t("item"),t("unit"),t("received"),t("issued"),t("adjust"),t("stock")],
        rows:totals.stocks.map(s=>[s.warehouse,s.order.code,s.order.snapshot.input.name,s.order.snapshot.input.unit,s.received,s.issued,s.adjustment,s.stock])},
      {title:t("trace"),headers:[t("doc"),t("po"),t("warehouse"),t("storey"),t("zone"),t("item"),t("unit"),t("qty"),t("revisionIFC"),t("element")],
        rows:view.entries.flatMap(e=>e.kind==="issue"&&e.status==="approved"?[[e.code,code.get(e.orderId)??"",e.warehouse,
          e.storey,e.zone,e.snapshot.input.name,e.snapshot.input.unit,e.quantity,e.link?.versionId??"",e.link?.guid??""]]:[])},
      {title:t("history"),headers:[t("doc"),t("day"),t("kind"),t("source"),costLabel("state"),t("qty"),t("value"),t("author"),t("reviewer"),t("alertsLabel"),t("evidence")],
        rows:view.entries.map(e=>[e.code,formatDay(e.date),t(e.kind),e.kind==="request"?e.snapshot.input.code:
          code.get(e.kind==="order"?e.requestId:e.orderId)??"",c(e.status),e.kind==="payment"?"":e.quantity,e.snapshot.value??"—",
          e.author,e.decidedAt?e.decidedBy+" · "+formatDate(e.decidedAt):"",e.snapshot.warnings.map(warning).join(" · "),[e.note,e.reason].filter(Boolean).join(" · ")])}
    ];
  };
  return <div className="row wrap ce-tools" data-testid="sp-report">
    <Report wide compact paperClassName="sp-report" title={t("title")} headers={[t("metric"),t("value")]} rows={rows} info={info}
      sections={sections} printNumber={n=>formatNumber(n,{maximumFractionDigits:15})}/>
  </div>;
}
