import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {remainingFieldQuantity,financeBalances,financeCutoff,fieldHeadroom,previewField,type FieldPayload,type ExecutionView} from "@sitekeep/shared";
import {formatDay,formatNumber} from "../../shared/lib/format";
import {money,norm} from "./calculate";
import {tr} from "./labels";
import {Editor,Grid,Pager} from "./Controls";
import {certificateDates,periodQuantities,type Certificate,type Payment} from "./field-cert";
import type {FieldTools} from "./field-tools";
import {certificateHeld,InspectionLinks,InspectionPicker,siteHeld} from "./field-inspections";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});
const today=()=>{
  const d=new Date();
  return new Date(d.getTime()-60000*d.getTimezoneOffset()).toISOString().slice(0,10);
};
const qty=(n:number)=>formatNumber(n,{maximumFractionDigits:15});

type Props={tools:FieldTools;entry?:Certificate|Payment;payments:boolean;close:()=>void};
export function FieldForm({tools,entry,payments,close}:Props){
  const {t}=useLabels();
  const {view}=tools;
  const [revision]=useState(view.revision);
  const [code,setCode]=useState(entry?.code??""),[title,setTitle]=useState(entry?.title??"");
  const [note,setNote]=useState(entry?.note??"");
  const balances=useMemo(()=>financeBalances(view),[view]);
  const [ref,select]=useState(()=>entry?.kind==="payment"?entry.certificateId:balances.find(b=>b.due>0)?.certificate.id??"");
  const selected=balances.find(b=>b.certificate.id===ref);
  const [inspectionIds,setInspections]=useState<string[]>(()=>entry?.kind==="certificate"?entry.inspectionIds??[]:[]);
  const held=payments?siteHeld(tools.site,selected?.certificate.inspectionIds):certificateHeld(tools.site,inspectionIds);
  const [amount,setAmount]=useState(entry?.kind==="payment"?String(entry.amount):"");
  const [limits]=useState(()=>certificateDates(view.entries,view.contract.content.date,today()));
  const [start,setStart]=useState(entry?.kind==="certificate"?entry.start:limits.start);
  const [end,setEnd]=useState(entry?.kind==="certificate"?entry.end:limits.end);
  const basis=payments?selected?.request?.date??selected?.certificate.date??view.contract.content.date:end;
  const floor=financeCutoff(view);
  const payable=selected&&Math.min(selected.due,fieldHeadroom(view));
  const minDate=basis<floor?floor:basis;
  const [date,setDate]=useState(()=>entry?.date??(payments?(today()<minDate?minDate:today()):limits.date<floor?floor:limits.date));
  const [values,change]=useState<Record<string,string>>(()=>entry?.kind==="certificate"?
    Object.fromEntries(entry.quantities.map(q=>[q.id,String(q.quantity)])):{});
  const left=useMemo(()=>new Map(view.lines.map(l=>[l.id,remainingFieldQuantity(l)])),[view.lines]);
  const quantities=useMemo(()=>periodQuantities(values,left),[values,left]);
  const meta={code:code.trim(),title:title.trim(),date,note:note.trim()};
  const payload:FieldPayload=payments?{...meta,kind:"payment",certificateId:ref,amount:Number(amount)}:
    {...meta,kind:"certificate",start,end,quantities:quantities??[],inspectionIds};
  const preview=previewField(view,payload,entry?.id);
  const blocked=revision!==view.revision?tools.issue("conflict"):
    (!payments&&!quantities)?t("qtyInvalid"):"error" in preview?tools.issue(preview.error):"";
  const ready=!!meta.code&&!!meta.title&&(payments?!!amount:!!Object.keys(values).length);
  async function save(){
    if(blocked)throw Error(blocked);
    await tools.send({action:"save",id:entry?.id,payload});
  }
  return <Editor wide={!payments} title={t(entry?(payments?"payment":"certificate"):(payments?"payNew":"certNew"))}
    close={close} onSave={save} disabled={!!blocked||held} action={t("save")}>
    <div className="ce-tip">
      <b>#{view.contract.number} · {view.contract.title}</b> {view.contract.content.party}
      <div>{t(payments?"invoiceHint":"qtyHint")}</div>
    </div>
    <div className="ce-grid">
      <label>{t(payments?"payCode":"docCode")}<input required maxLength={80} data-testid="field-code" value={code}
        onChange={e=>setCode(e.target.value)}/></label>
      <label>{t("title")}<input required maxLength={250} data-testid="field-title" value={title}
        onChange={e=>setTitle(e.target.value)}/></label>
      <label>{t(payments?"payDate":"docDate")}<input type="date" data-testid="field-date" required min={minDate}
        value={date} onChange={e=>setDate(e.target.value)}/></label>
    </div>
    {payments?<div className="fc-payment">
      <label>{t("certificate")}<select required data-testid="field-cert-ref" value={ref} onChange={e=>{
        const choice=balances.find(b=>b.certificate.id===e.target.value);
        const earliest=choice?.request?.date??choice?.certificate.date;
        if(earliest&&earliest>date)setDate(earliest);
        select(e.target.value);
      }}>
        {balances.filter(b=>b.due>0||b.certificate.id===ref).map(({certificate:c,due})=>
          <option value={c.id} key={c.id}>{c.code} · {c.title} · {formatDay(c.end)} · {money(due)} đ</option>)}
      </select></label>
      <label>{t("amount")}<input data-testid="field-amount" type="number" min={1} max={payable} step={1} required
        value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      {selected&&<div className="fc-summary">
        <span>{t("due")} · <b>{money(selected.due)}</b></span>
        <span>{t("paid")} · {money(selected.paid)}</span>
        {payable!==undefined&&payable<selected.due&&<span>{t("available")} · {money(payable)}</span>}
        {selected.request&&<span>{t("offset")} · {selected.request.code} · {money(selected.certificate.value!-selected.paid-selected.due)}</span>}
      </div>}
      <small className="muted">{t("intHint")}</small>
      <InspectionLinks site={tools.site} ids={selected?.certificate.inspectionIds}/>
    </div>:<>
      <div className="ce-grid">
        <label>{t("start")}<input type="date" required min={limits.start} data-testid="field-from" value={start}
          onChange={e=>setStart(e.target.value)}/></label>
        <label>{t("end")}<input type="date" required min={start} data-testid="field-to" value={end}
          onChange={e=>{setEnd(e.target.value);if(date<e.target.value)setDate(e.target.value);}}/></label>
      </div>
      <InspectionPicker site={tools.site} ids={inspectionIds} change={setInspections}/>
      <Quantities view={view} values={values} change={change}/>
    </>}
    <label>{tr("note")}<textarea data-testid="field-note" rows={2} maxLength={1500} value={note}
      onChange={e=>setNote(e.target.value)}/></label>
    {blocked?(ready||revision!==view.revision||!quantities)&&<p role="alert" className="ce-warning">{blocked}</p>:
      "value" in preview&&<div className="ce-tip" role="status" data-testid="field-preview">
        <div className="fc-summary">
          <span>{t(payments?"afterPayment":"preview")} · <b>{money(payments?selected!.due-preview.value:preview.value)}</b></span>
          <span>{t("cumulative")} · <b>{money(payments?preview.paid:preview.certified)}</b></span>
        </div>
        {!payments&&<div className="small">{t("previewHint")}</div>}
      </div>}
  </Editor>;
}

type LineProps={view:ExecutionView;values:Record<string,string>;change:(values:Record<string,string>)=>void};
function Quantities({view,values,change}:LineProps){
  const {t:field}=useTranslation("coordination",{keyPrefix:"execution"});
  const {t}=useLabels();
  const [query,find]=useState(""),[page,go]=useState(0),[only,check]=useState(false);
  const scopes=useMemo(()=>new Map(view.contract.content.scopes.map(g=>[g.id,g.name])),[view.contract.content.scopes]);
  const search=norm(query);
  const filled=Object.values(values).filter(raw=>raw.trim()&&Number(raw.replace(",","."))!==0).length;
  const rows=view.lines.filter(l=>(!only||!!values[l.id]?.trim())&&
    (!search||norm([l.code,l.name,scopes.get(l.group)].join(" ")).includes(search)));
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/30)-1));
  const headers=[tr("workName"),t("revised"),t("accepted"),t("left"),t("thisPeriod"),tr("unitPrice")];
  return <div className="fc-table fc-qty">
    <div className="row wrap ce-tools">
      <input type="search" placeholder={tr("filterNameCode")} aria-label={tr("filterNameCode")} value={query}
        onChange={e=>{find(e.target.value);go(0);}}/>
      <label className="ce-check"><input type="checkbox" checked={only} onChange={e=>{check(e.target.checked);go(0);}}/>{t("entered")}</label>
      <b>{t("lines")} · {filled}</b>
    </div>
    {!rows.length?<p>{tr("noMatches")}</p>:<Grid headers={headers} label={t("thisPeriod")}>
      {rows.slice(current*30,current*30+30).map(l=>{
        const left=remainingFieldQuantity(l);
        const raw=values[l.id]??"";
        const parsed=periodQuantities({[l.id]:raw},new Map([[l.id,left]]));
        const bad=!parsed||(parsed[0]?.quantity??0)>left;
        return <tr key={l.id}>
          <td className="ce-text"><b>{l.code}</b> · {l.name}<small>{scopes.get(l.group)} · {l.unit}</small></td>
          <td className="ce-number" data-label={headers[1]}>{qty(l.quantity)}</td>
          <td className="ce-number" data-label={headers[2]}>{qty(l.accepted)}</td>
          <td className="ce-number" data-label={headers[3]}>{qty(left)}</td>
          <td data-label={headers[4]}><input inputMode="decimal" maxLength={24} data-testid="field-qty"
            aria-label={[l.code,l.name,l.unit,t("thisPeriod")].join(" · ")} value={raw} aria-invalid={bad}
            disabled={left<=0&&!raw} onChange={e=>change({...values,[l.id]:e.target.value})}/>
            {left>0&&<button type="button" className="small fc-fill" data-testid="field-fill"
              onClick={()=>change({...values,[l.id]:String(left)})}>{field("finishQty")}</button>}</td>
          <td className="ce-number" data-label={headers[5]}>{qty(l.rate)}</td>
        </tr>;
      })}
    </Grid>}
    <Pager page={current} set={go} total={rows.length}/>
  </div>;
}
