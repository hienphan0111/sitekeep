import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {SupplyOrder,SupplyRequest} from "@sitekeep/shared";
import {formatDay,formatDate} from "../../shared/lib/format";
import {Report} from "../nni/ReportActions";
import {Grid,Pager} from "./Controls";
import {money,norm,value} from "./calculate";
import {tr,costLabel} from "./labels";
import type {SupplyTools} from "./supply-tools";
import {OrderEditor,OrderReview} from "./supply-orders-dialogs";
import "./field-cert.css";
import "./supply-orders.css";

type Entry=SupplyRequest|SupplyOrder;
type Props={tools:SupplyTools;mode:Entry["kind"]};
type Panel={mode:"edit";entry?:Entry}|{mode:"details"|"approve"|"reject";entry:Entry};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplyOrders"});

export function SupplyOrders(props:Props){
  return <Register {...props} key={props.tools.id+"-"+props.mode}/>;
}

function Register({tools,mode}:Props){
  const {t}=useLabels();
  const {t:c}=useTranslation("coordination",{keyPrefix:"fieldCert"});
  const {view,totals}=tools;
  const [panel,open]=useState<Panel>();
  const [query,find]=useState(""),[status,filter]=useState(""),[page,go]=useState(0);
  const requisitions=useMemo(()=>new Map(totals.requests.map(b=>[b.request.id,b])),[totals]);
  const orders=useMemo(()=>new Map(totals.orders.map(b=>[b.order.id,b])),[totals]);
  const entries=useMemo(()=>view.entries.filter((e):e is Entry=>e.kind===mode)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[mode,view.entries]);
  const search=norm(query);
  const matches=entries.filter(e=>{
    if(status&&e.status!==status)return false;
    const p=e.snapshot.input;
    const extra=e.kind==="order"?[e.supplier,requisitions.get(e.requestId)?.request.code]:[e.source?.code];
    return !search||norm([e.code,p.code,p.name,...extra].join(" ")).includes(search);
  });
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1));
  const request=mode==="request";
  const available=request?view.book.prices.some(p=>p.kind==="material"||p.kind==="equipment"):
    totals.requests.some(row=>row.remaining>0);
  const headers=[t(mode),t("item"),tr("quantity"),t(request?"unplaced":"pending"),t("value"),costLabel("state"),tr("actions")];
  const shared={close:()=>open(undefined),tools:{...tools,send:async (cmd:Parameters<SupplyTools["send"]>[0])=>{
    await tools.send(cmd);go(0);find("");filter("");
  }}};
  return <section className="card ce-panel fc-table so-register">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t(mode)}</h2>
      <button className="primary" data-testid={"supply-new-"+mode} disabled={!available}
        onClick={()=>open({mode:"edit"})}>{t(request?"newRequest":"newOrder")}</button>
    </div>
    <p className={available?"muted":"ce-tip"}>{available?t(request?"requestHint":"orderHint"):t(request?"noItems":"noRequest")} {!view.admin&&c("onlyAdmin")}</p>
    {!!entries.length&&<div className="row wrap ce-tools">
      <input type="search" aria-label={t("search")} placeholder={t("search")} value={query}
        onChange={ev=>{find(ev.target.value);go(0);}}/>
      <select aria-label={costLabel("state")} value={status} onChange={ev=>{filter(ev.target.value);go(0);}}>
        <option value="">{c("all")}</option>
        {(["draft","approved","rejected"] as const).map(s=><option key={s} value={s}>{c(s)}</option>)}
      </select>
    </div>}
    {!matches.length?<p>{entries.length?tr("noMatches"):t("empty")}</p>:
      <Grid label={t(mode)} headers={headers}>
        {matches.slice(current*30,current*30+30).map(e=>{
          const p=e.snapshot.input;
          const parent=e.kind==="order"?requisitions.get(e.requestId)?.request:undefined;
          const remaining=e.kind==="request"?requisitions.get(e.id)?.remaining:orders.get(e.id)?.remaining;
          return <tr key={e.id} data-testid="so-entry">
            <td><b>{e.code}</b><small>{formatDay(e.date)} · {e.author}</small>{parent&&<small>{parent.code}</small>}</td>
            <td className="ce-text">{[p.code,p.name].filter(Boolean).join(" · ")}
              <small>{e.kind==="order"?e.supplier:e.source?.code}</small></td>
            <td data-label={headers[2]} className="ce-number">{value(e.quantity)} {p.unit}</td>
            <td data-label={headers[3]} className="ce-number">{value(remaining)}</td>
            <td data-label={headers[4]} className="ce-number">{money(e.snapshot.value)}</td>
            <td data-label={headers[5]}><span className={"fc-status "+e.status}>{c(e.status)}</span>
              {e.snapshot.warnings.map(w=><small key={w} className="ce-warn">{tools.warning(w)}</small>)}</td>
            <td><div className="fc-actions">
              <button className="small" data-testid="so-details" onClick={()=>open({mode:"details",entry:e})}>{tr("details")}</button>
              {e.status==="approved"&&e.kind==="order"&&<PurchasePrint order={e} request={parent}/>}
              {e.status==="draft"&&<>
                <button className="small" data-testid="so-edit" onClick={()=>open({mode:"edit",entry:e})}>{c("edit")}</button>
                {view.admin&&(["approve","reject"] as const).map(action=>
                  <button key={action} data-testid={"so-"+action} className={action==="approve"?"small primary":"small"}
                    onClick={()=>open({mode:action,entry:e})}>{c(action)}</button>)}
              </>}
            </div></td>
          </tr>;
        })}
      </Grid>}
    <Pager page={current} total={matches.length} set={go}/>
    {panel?.mode==="edit"&&<OrderEditor {...shared} mode={mode} entry={panel.entry}/>}
    {panel&&panel.mode!=="edit"&&<OrderReview {...shared} mode={panel.mode} entry={panel.entry}/>}
  </section>;
}

function PurchasePrint({order:e,request}:{order:SupplyOrder;request?:SupplyRequest}){
  const {t}=useLabels();
  const p=e.snapshot.input;
  const info=[formatDay(e.date)+" · "+tr("supplier")+" · "+e.supplier,
    t("delivery")+" · "+formatDay(e.delivery)+" · "+t("request")+" · "+(request?.code??"—")].join("\n");
  return <div className="fc-actions" data-testid="so-print">
    <Report compact paperClassName="so-paper" title={t("order")+" · "+e.code} info={info}
      headers={[tr("code"),t("item"),tr("unitShort"),tr("quantity"),tr("unitPriceVnd"),tr("freightVnd"),tr("sitePrice"),t("value")]}
      widths={[10,18,8,10,13,12,13,16]} printNumber={value}
      rows={[[p.code,p.name,p.unit,e.quantity,e.price,e.freight,e.price+e.freight,e.snapshot.value??"—"]]}
      sections={[{title:t("references"),headers:[tr("name"),t("contents")],widths:[30,70],
        rows:[[t("terms"),e.terms||"—"],[t("issued"),e.decidedBy??"—"],[t("issuedAt"),e.decidedAt?formatDate(e.decidedAt):"—"]]}]}
      signatures={[t("buyer"),t("seller")]}/>
  </div>;
}
