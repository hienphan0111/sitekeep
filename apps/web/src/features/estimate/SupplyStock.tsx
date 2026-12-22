import {useMemo,useState,type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import type {SupplyEntry,SupplyOrder} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {Grid,Pager} from "./Controls";
import {api} from "../../shared/api/api";
import {useLoad} from "../../app/context/project";
import {norm,value} from "./calculate";
import {costLabel,tr} from "./labels";
import type {SupplyTools} from "./supply-tools";
import {destinations,fullGuid,warehouseNames,stockKinds,stockSearch,stockViewer,type Movement,type StockKind} from "./supply-stock";
import {StockEditor,StockReview} from "./supply-stock-dialogs";
import "./field-cert.css";
import "./supply-stock.css";

type Props={tools:SupplyTools};
type Panel={mode:"edit";kind:StockKind;entry?:Movement}|{mode:"details"|"approve"|"reject";entry:Movement};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplyStock"});
const movement=(row:SupplyEntry):row is Movement=>row.kind==="receipt"||row.kind==="issue"||row.kind==="count";
const orderLabel=(order:SupplyOrder)=>[order.code,order.snapshot.input.code,order.snapshot.input.name,order.supplier].join(" · ");

function Pages<T>({rows,label,headers,render}:{rows:T[];label:string;headers:string[];render:(item:T)=>ReactNode}){
  const [page,set]=useState(0);
  const current=Math.max(0,Math.min(Math.ceil(rows.length/30)-1,page));
  if(!rows.length)return <p className="muted">{tr("noMatches")}</p>;
  return <>
    <Grid label={label} headers={headers}>{rows.slice(current*30,current*30+30).map(render)}</Grid>
    <Pager page={current} set={set} total={rows.length}/>
  </>;
}

function Destination({id,entry:e,versions}:{id:string;entry:Movement;versions:Map<string,string>}){
  const {t}=useLabels();
  if(e.kind!=="issue")return <>—</>;
  return <>{e.storey} · {e.zone}
    {e.link&&<small><a href={stockViewer(id,e.link)} target="_blank" rel="noopener noreferrer">
      {t("view")} · {versions.get(e.link.versionId)??e.link.versionId} · {e.link.guid} ↗
    </a></small>}
  </>;
}

export function SupplyStock({tools}:Props){
  const {t}=useLabels();
  const {t:c}=useTranslation("coordination",{keyPrefix:"fieldCert"});
  const {id,view,totals}=tools;
  const [panel,open]=useState<Panel>(),[query,search]=useState(""),[warehouse,filter]=useState("");
  const [location,locate]=useState(""),[kind,choose]=useState(""),[status,setStatus]=useState("");
  const orders=useMemo(()=>new Map(totals.orders.map(r=>[r.order.id,r.order])),[totals]);
  const movements=useMemo(()=>view.entries.filter(movement).reverse(),[view.entries]);
  const linked=movements.some(e=>e.kind==="issue"&&e.link);
  const {data}=useLoad(()=>linked?api.modelVersions(id):Promise.resolve([]),[id,linked]);
  const versions=useMemo(()=>new Map(data?.map(v=>[v.id,v.fileName+" · V"+v.version])),[data]);
  const warehouses=warehouseNames([...totals.stocks.map(r=>r.warehouse),...movements.map(e=>e.warehouse)]);
  const q=stockSearch(query),place=stockSearch(location);
  const match=(order:SupplyOrder,store:string)=>(!warehouse||norm(warehouse)===norm(store))&&(!q||stockSearch(orderLabel(order)).includes(q));
  const bins=totals.stocks.filter(r=>match(r.order,r.warehouse));
  const matches=movements.filter(e=>{
    if(!match(orders.get(e.orderId)!,e.warehouse))return false;
    if(fullGuid(location))return e.kind==="issue"&&e.link?.guid===location.trim();
    return !place||e.kind==="issue"&&stockSearch([e.storey,e.zone,e.link?.guid,e.link?.versionId].join(" ")).includes(place);
  });
  const issued=destinations(matches);
  const visible=matches.filter(e=>(!kind||e.kind===kind)&&(!status||e.status===status));
  const disabled={receipt:!totals.orders.some(r=>r.remaining>0),count:!totals.stocks.length,issue:!totals.stocks.some(r=>r.stock>0)};
  const dialog={close:()=>open(undefined),tools:{...tools,send:async cmd=>{
    await tools.send(cmd);
    search("");filter("");locate("");choose("");setStatus("");
  }} satisfies SupplyTools};
  const binHeaders=[t("order"),t("warehouse"),t("received"),t("issued"),t("adjustment"),t("stock")];
  const issuedHeaders=[t("order"),t("warehouse"),t("destination"),t("slips"),t("issued")];
  const headers=[t("record"),t("warehouse"),t("destination"),tr("quantity"),costLabel("state"),tr("actions")];
  return <div className="ss-stock">
    <section className="card ce-panel fc-table">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("inventory")}</h2>
        {stockKinds.map(k=><button type="button" key={k} className={k==="receipt"?"primary":""}
          data-testid={"stock-"+k} disabled={disabled[k]} onClick={()=>open({mode:"edit",kind:k})}>{t(k)}</button>)}
      </div>
      <p className="muted">{!totals.orders.length?t("needPO"):t("hint")} {!view.admin&&c("onlyAdmin")}</p>
      <div className="row wrap ce-tools">
        <input type="search" data-testid="stock-filter" aria-label={t("search")} placeholder={t("search")} value={query}
          onChange={e=>search(e.target.value)}/>
        <select aria-label={t("warehouse")} value={warehouse} data-testid="stock-bin" onChange={e=>filter(e.target.value)}>
          <option value="">{t("everyWarehouse")}</option>
          {warehouses.map(name=><option key={name}>{name}</option>)}
        </select>
      </div>
      {!totals.stocks.length?<p className="ce-tip">{t("empty")}</p>:
        <Pages key={JSON.stringify([query,warehouse])} rows={bins} label={t("inventory")} headers={binHeaders} render={row=>
          <tr key={JSON.stringify([row.order.id,row.warehouse])}>
            <td className="ce-text"><b>{row.order.code} · {row.order.snapshot.input.name}</b>
              <small>{row.order.snapshot.input.code} · {row.order.supplier} · {row.order.snapshot.input.unit}</small></td>
            <td data-label={binHeaders[1]}>{row.warehouse}</td>
            <td data-label={binHeaders[2]} className="ce-number">{value(row.received)}</td>
            <td data-label={binHeaders[3]} className="ce-number">{value(row.issued)}</td>
            <td data-label={binHeaders[4]} className={row.adjustment?"ce-number ce-warn":"ce-number"}>{value(row.adjustment)}</td>
            <td data-label={binHeaders[5]} className="ce-number"><strong data-testid="stock-onhand">{value(row.stock)}</strong></td>
          </tr>}/>}
    </section>
    <section className="card ce-panel fc-table">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("byPlace")}</h2>
        <input type="search" aria-label={t("findPlace")} placeholder={t("findPlace")} data-testid="stock-find-place"
          value={location} onChange={e=>locate(e.target.value)}/>
      </div>
      <p className="small muted">{t("placeHint")}</p>
      {!!issued.length?<Pages key={JSON.stringify([query,warehouse,location])} rows={issued} label={t("byPlace")} headers={issuedHeaders}
        render={({movement:e,count,quantity})=><tr key={e.id} data-testid="stock-destination">
          <td className="ce-text"><b>{orders.get(e.orderId)?.code} · {e.snapshot.input.name}</b></td>
          <td data-label={issuedHeaders[1]}>{e.warehouse}</td>
          <td data-label={issuedHeaders[2]}><Destination id={id} entry={e} versions={versions}/></td>
          <td data-label={issuedHeaders[3]} className="ce-number">{count}</td>
          <td data-label={issuedHeaders[4]} className="ce-number">{value(quantity)} {e.snapshot.input.unit}</td>
        </tr>}/>:<p>{t("noDestination")}</p>}
    </section>
    <section className="card ce-panel fc-table">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("history")}</h2>
        <select aria-label={t("allTypes")} value={kind} onChange={e=>choose(e.target.value)}>
          <option value="">{t("allTypes")}</option>
          {stockKinds.map(k=><option key={k} value={k}>{t(k)}</option>)}
        </select>
        <select aria-label={costLabel("state")} value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">{c("all")}</option>
          {(["draft","approved","rejected"] as const).map(s=><option key={s} value={s}>{c(s)}</option>)}
        </select>
      </div>
      {!!movements.length?<Pages key={JSON.stringify([query,warehouse,location,kind,status])} rows={visible} label={t("history")}
        headers={headers} render={e=><tr key={e.id} data-testid="stock-movement">
          <td className="ce-text"><b>{e.code}</b> · {t(e.kind)} · {formatDay(e.date)}
            <small>{orders.get(e.orderId)?.code} · {e.snapshot.input.name}</small></td>
          <td data-label={headers[1]}>{e.warehouse}</td>
          <td data-label={headers[2]}><Destination id={id} entry={e} versions={versions}/></td>
          <td className="ce-number" data-label={headers[3]}>{value(e.quantity)} {e.snapshot.input.unit}
            {e.kind==="count"&&<small>{t("adjustment")} · {value(e.snapshot.delta)}</small>}</td>
          <td data-label={headers[4]}><span className={"fc-status "+e.status}>{c(e.status)}</span></td>
          <td><div className="fc-actions">
            <button className="small" data-testid="stock-details" onClick={()=>open({mode:"details",entry:e})}>{tr("details")}</button>
            {e.status==="draft"&&<>
              <button className="small" data-testid="stock-edit" onClick={()=>open({mode:"edit",kind:e.kind,entry:e})}>{c("edit")}</button>
              {view.admin&&(["approve","reject"] as const).map(mode=>
                <button key={mode} className={mode==="approve"?"primary small":"small"} data-testid={"stock-"+mode}
                  onClick={()=>open({mode,entry:e})}>{c(mode)}</button>)}
            </>}
          </div></td>
        </tr>}/>:<p>{t("noSlips")}</p>}
    </section>
    {panel?.mode==="edit"&&<StockEditor {...dialog} kind={panel.kind} entry={panel.entry}/>}
    {panel&&panel.mode!=="edit"&&<StockReview {...dialog} mode={panel.mode} entry={panel.entry}/>}
  </div>;
}
