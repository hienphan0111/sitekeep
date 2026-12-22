import {useState} from "react";
import {useTranslation} from "react-i18next";
import {previewSupply,roundDong,supplyDate,type SupplyEntry} from "@sitekeep/shared";
import {formatDate,formatDay} from "../../shared/lib/format";
import {Editor,Grid,Modal,Pager} from "./Controls";
import {money,norm} from "./calculate";
import {tr,costLabel} from "./labels";
import {supplyToday,parsePayment} from "./supply-dashboard";
import type {SupplyTools} from "./supply-tools";

type Payment=Extract<SupplyEntry,{kind:"payment"}>;
type Panel={mode:"edit"|"approve"|"reject"|"details";entry?:Payment};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supply"});
const useStatus=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});

export function SupplyPayments({tools}:{tools:SupplyTools}){
  const {t}=useLabels(),{t:c}=useStatus();
  const {view,totals}=tools;
  const [panel,show]=useState<Panel>(),[page,go]=useState(0),[query,find]=useState("");
  const orders=new Map(totals.orders.map(r=>[r.order.id,r.order]));
  const entries=view.entries.filter((e):e is Payment=>e.kind==="payment").reverse();
  const rows=entries.filter(e=>{
    const o=orders.get(e.orderId);
    return norm([o?.code,o?.supplier,e.code,e.snapshot.input.name,e.note].join(" ")).includes(norm(query));
  });
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/30)-1));
  const eligible=totals.orders.some(r=>r.due>0);
  return <section className="card ce-panel">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("payment")}</h2>
      <button className="primary" data-testid="sp-new-payment" disabled={!eligible} onClick={()=>show({mode:"edit"})}>{t("newPayment")}</button>
    </div>
    <p className="muted">{t("paymentHint")} {!view.admin&&c("onlyAdmin")}</p>
    {!eligible&&<p className="ce-tip">{t("needOrder")}</p>}
    {!!entries.length&&<div className="row wrap ce-tools">
      <input type="search" aria-label={tr("filterNameCode")} placeholder={tr("filterNameCode")} value={query}
        onChange={e=>{find(e.target.value);go(0);}}/>
    </div>}
    {rows.length>0?<Grid label={t("payment")} headers={[t("doc"),t("po"),t("supplier"),t("amount"),costLabel("state"),tr("actions")]}>
      {rows.slice(current*30,current*30+30).map(e=><tr key={e.id} data-testid="sp-cash-row">
        <td><b>{e.code}</b><div className="muted">{formatDay(e.date)}</div></td>
        <td>{orders.get(e.orderId)?.code}</td><td className="ce-text">{orders.get(e.orderId)?.supplier}</td>
        <td className="ce-number">{money(e.amount)}</td><td>{c(e.status)}</td>
        <td><div className="row wrap">
          <button className="small" data-testid="sp-details" onClick={()=>show({mode:"details",entry:e})}>{tr("details")}</button>
          {e.status==="draft"&&<>
            <button className="small" data-testid="sp-edit" onClick={()=>show({mode:"edit",entry:e})}>{c("edit")}</button>
            {view.admin&&(["approve","reject"] as const).map(mode=><button key={mode} className={mode==="approve"?"small primary":"small"}
              data-testid={"sp-"+mode} onClick={()=>show({mode,entry:e})}>{c(mode)}</button>)}
          </>}
        </div></td>
      </tr>)}
    </Grid>:!!entries.length&&<p>{tr("noMatches")}</p>}
    <Pager total={rows.length} page={current} set={go}/>
    {panel&&<PaymentPanel panel={panel} tools={tools} close={()=>show(undefined)} saved={()=>{find("");go(0);}}/>}
  </section>;
}

function PaymentPanel({tools,panel,close,saved}:{tools:SupplyTools;panel:Panel;close:()=>void;saved:()=>void}){
  const {t}=useLabels(),{t:c}=useStatus();
  const {totals,view}=tools;
  const {mode,entry:e}=panel;
  const [rev]=useState(view.revision);
  const floor=supplyDate(view),today=supplyToday();
  const options=totals.orders.filter(r=>r.due>0||r.order.id===e?.orderId);
  const [orderId,pick]=useState(e?.orderId??options[0]?.order.id??"");
  const [date,day]=useState(e?.date??(today>floor?today:floor)),[code,rename]=useState(e?.code??"");
  const [raw,type]=useState(String(e?.amount??"")),[note,write]=useState(e?.note??"");
  const [confirmed,confirm]=useState(false),[reason,reject]=useState("");
  const row=options.find(r=>r.order.id===orderId);
  const amount=parsePayment(raw);
  const payload=amount&&code.trim()?{kind:"payment" as const,orderId,code:code.trim(),note:note.trim(),date,amount}:null;
  const preview=payload&&previewSupply(view,payload,e?.id);
  const issue=raw&&!amount?t("amountHint"):preview&&"error" in preview?tools.issue(preview.error):"";
  const title=t("payment")+" · "+(mode==="details"?tr("details"):c(mode));
  const info=row&&<div className="ce-tip">
    <b>{row.order.code} · {row.order.supplier} · {row.order.snapshot.input.name}</b>
    <div>{t("committed")} · {money(row.order.snapshot.value)} đ</div>
    <div>{t("receiptValue")} · {money(roundDong(row.received*(row.order.price+row.order.freight)))} đ</div>
    <div>{t("due")} · {money(row.due)} đ</div>
  </div>;
  const details=e&&<>
    <p><b>{e.code} · {formatDay(e.date)} · {money(e.amount)} đ</b> · {c(e.status)}</p>
    <p>{t("author")} · {e.author} · {formatDate(e.updatedAt)}</p>
    {e.note&&<p>{e.note}</p>}
    {e.decidedAt&&<p>{t("reviewer")} · {e.decidedBy} · {formatDate(e.decidedAt)}</p>}
    {e.reason&&<p>{c("reason")} · {e.reason}</p>}
  </>;
  if(mode==="details")return <Modal title={title} close={close}>
    <div className="ce-body ce-fields">{details}{info}
      {e?.snapshot.warnings.map(k=><p className="ce-warning" key={k}>{tools.warning(k)}</p>)}
    </div>
  </Modal>;
  const disabled=view.revision!==rev||(mode==="reject"?!reason.trim():!preview||"error" in preview||(mode==="approve"&&!confirmed));
  async function submit(){
    if(disabled)return;
    if(mode==="edit"&&payload)await tools.send({action:"save",id:e?.id,payload});
    else if(mode==="reject"&&e)await tools.send({action:"reject",id:e.id,reason:reason.trim()});
    else if(mode==="approve"&&e)await tools.send({action:"approve",id:e.id});
    saved();
  }
  return <Editor title={title} onSave={submit} close={close} disabled={disabled} action={c(mode==="edit"?"save":mode)}>
    {mode==="edit"?<>
      <label>{t("po")}<select data-testid="sp-order" required value={orderId} onChange={ev=>pick(ev.target.value)}>
        {options.map(r=><option value={r.order.id} key={r.order.id}>{r.order.code} · {r.order.supplier} · {money(r.due)} đ</option>)}
      </select></label>
      <div className="sp-pair">
        <label>{t("doc")}<input required maxLength={80} data-testid="sp-code" value={code} onChange={ev=>rename(ev.target.value)}/></label>
        <label>{t("day")}<input type="date" required min={floor} data-testid="sp-date" value={date} onChange={ev=>day(ev.target.value)}/></label>
      </div>
      <label>{t("amount")}<input required inputMode="numeric" maxLength={20} data-testid="sp-amount" value={raw} onChange={ev=>type(ev.target.value)}/></label>
      <label>{tr("note")}<textarea rows={2} maxLength={1500} data-testid="sp-note" value={note} onChange={ev=>write(ev.target.value)}/></label>
    </>:details}
    {info}
    {mode==="reject"?<label>{c("reason")}<textarea required rows={3} maxLength={1000} data-testid="sp-reason" value={reason} onChange={ev=>reject(ev.target.value)}/></label>:
      <>
        {issue&&<p role="alert" className="ce-warning">{issue}</p>}
        {preview&&"snapshot" in preview&&row&&amount&&<>
          <strong>{t("balanceAfter")} · {money(row.due-amount)} đ</strong>
          {preview.snapshot.warnings.map(k=><p key={k} data-testid="sp-pay-warning" className="ce-warning">{tools.warning(k)}</p>)}
        </>}
        {mode==="approve"&&<label className="ce-check">
          <input type="checkbox" data-testid="sp-confirm" checked={confirmed} onChange={ev=>confirm(ev.target.checked)}/>{t("check")}
        </label>}
      </>}
  </Editor>;
}
