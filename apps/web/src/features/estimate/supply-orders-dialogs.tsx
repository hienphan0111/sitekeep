import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {addFieldQuantity,previewSupply,supplyDate,supplyNeedsNote,supplyOffers,
  type BoqReport,type SupplyPayload,type SupplyOrder,type SupplyRequest} from "@sitekeep/shared";
import {formatDate,formatDay} from "../../shared/lib/format";
import {reportUrl} from "../coordination/boq-report";
import {documentsApi} from "../documents/api";
import {Editor,Modal} from "./Controls";
import {money,norm,priceName,value} from "./calculate";
import {costLabel,tr} from "./labels";
import {ModelSource,OfferTable} from "./supply-orders-pickers";
import {offerKey,offerTerms,purchaseNumber,quantityText,sourceFrom} from "./supply-orders-form";
import type {SupplyTools} from "./supply-tools";

type Entry=SupplyRequest|SupplyOrder;
type Shared={tools:SupplyTools;close:()=>void};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplyOrders"});
const useCommon=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});

function today(){
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function OrderEditor({tools,mode,entry,close}:Shared & {mode:Entry["kind"];entry?:Entry}){
  const {t}=useLabels(),{t:c}=useCommon();
  const {view,id,totals}=tools;
  const request=mode==="request";
  const pr=entry?.kind==="request"?entry:undefined;
  const po=entry?.kind==="order"?entry:undefined;
  const floor=supplyDate(view);
  const [date,changeDate]=useState(()=>entry?.date??(today()<floor?floor:today()));
  const [due,changeDue]=useState(pr?.needBy??po?.delivery??date);
  const [code,setCode]=useState(entry?.code??""),[note,setNote]=useState(entry?.note??"");
  const [revision]=useState(view.revision);
  const byInput=useMemo(()=>new Map(totals.items.map(row=>[row.input.id,row])),[totals.items]);
  const inputs=useMemo(()=>view.book.prices.filter(p=>p.kind==="material"||p.kind==="equipment")
    .sort((a,b)=>Number(byInput.has(b.id))-Number(byInput.has(a.id))),[view.book,byInput]);
  const [inputId,setInput]=useState(pr?.inputId??inputs[0]?.id??"");
  const [search,find]=useState("");
  const item=byInput.get(inputId);
  const options=totals.requests.filter(r=>r.remaining>0||r.request.id===po?.requestId);
  const [requestId,pickRequest]=useState(po?.requestId??options[0]?.request.id??"");
  const parent=options.find(r=>r.request.id===requestId);
  const input=request?inputs.find(p=>p.id===inputId):parent?.request.snapshot.input;
  const available=(id:string)=>{
    const item=byInput.get(id);
    return item?.planned==null?"":quantityText(addFieldQuantity(item.planned,-item.requested));
  };
  const [qty,setQty]=useState(()=>entry?quantityText(entry.quantity):request?available(inputId):quantityText(parent?.remaining??null));
  const [ifc,setIfc]=useState(!!pr?.source);
  const [version,setVersion]=useState(pr?.source?.versionId??""),[line,setLine]=useState(pr?.source?.code??"");
  const [factor,setFactor]=useState(String(pr?.source?.usage??1));
  const [report,setReport]=useState<BoqReport>();
  const source=ifc?sourceFrom(report,version,line,factor):null;
  const quantity=ifc?(source?Number((source.quantity*source.usage).toFixed(6)):null):purchaseNumber(qty);

  const offers=useMemo(()=>!request&&input?supplyOffers(view,input):[],[view,input,request]);
  const [choice,pick]=useState(()=>offerKey(po,offers));
  const [manual,setManual]=useState(()=>({
    supplier:po&&!po.offerId?po.supplier:"",price:po&&!po.offerId?String(po.price):"",
    freight:po&&!po.offerId?String(po.freight):"0"
  }));
  const [terms,setTerms]=useState(po?.terms??"");
  const offer=offerTerms(choice,offers,manual);
  const base={code:code.trim(),date,note:note.trim()};
  const payload:SupplyPayload|null=!quantity||!input?null:request?
    {kind:"request",...base,inputId,quantity,needBy:due,source}:
    offer?{kind:"order",...base,requestId,quantity,...offer,delivery:due,terms:terms.trim()}:null;
  const preview=payload&&base.code?previewSupply(view,payload,entry?.id):null;
  const snapshot=preview&&"snapshot" in preview?preview.snapshot:null;
  const required=!!payload&&supplyNeedsNote(payload,snapshot?.warnings??[]);
  const issue=view.revision!==revision?tr("staleEstimate"):date<floor||due<date?tools.issue("date"):
    (!ifc&&qty&&!quantity)||(ifc&&line&&report&&(!quantity||quantity>1e12))?t("quantityError"):
    choice==="manual"&&manual.supplier.trim()&&manual.price&&!offer?tools.issue("missingPrice"):
    preview&&"error" in preview?tools.issue(preview.error):"";
  const blocked=!!issue||!snapshot||(required&&!base.note);
  return <Editor wide title={t(request?"newRequest":"newOrder")} close={close} action={c("save")} disabled={blocked}
    onSave={async()=>{if(payload&&!blocked)await tools.send({action:"save",payload,id:entry?.id});}}>
    <div className="ce-grid">
      <label>{c("payCode")} *<input data-testid="so-code" required maxLength={80} value={code} onChange={ev=>setCode(ev.target.value)}/></label>
      <label>{t("date")} *<input data-testid="so-date" required type="date" min={floor} value={date} onChange={ev=>{
        const d=ev.target.value;
        if(due===date||due<d)changeDue(d);
        changeDate(d);
      }}/></label>
      <label>{t(request?"needBy":"delivery")} *<input required data-testid="so-due" type="date" min={date} value={due}
        onChange={ev=>changeDue(ev.target.value)}/></label>
    </div>
    {floor!=="1900-01-01"&&<p className="small muted">{t("earliest")} · {formatDay(floor)}</p>}
    {entry&&entry.snapshot.bookRevision!==view.bookRevision&&<div className="ce-warning">{tools.issue("staleSource")}</div>}
    {request?<div className="so-source">
      <div className="so-pair">
        <label>{t("item")} *
          {inputs.length>30&&<input type="search" placeholder={tr("searchPrices")} aria-label={tr("searchPrices")}
            value={search} onChange={ev=>find(ev.target.value)}/>}
          <select required data-testid="so-input" value={input?.id??""} onChange={ev=>{
            setInput(ev.target.value);setQty(available(ev.target.value));setFactor("1");setLine("");
          }}>
            <option value="">{tr("pickResource")}</option>
            {inputs.filter(p=>p.id===inputId||!search||norm(priceName(p)).includes(norm(search))).map(p=>
              <option value={p.id} key={p.id}>{priceName(p)}</option>)}
          </select>
        </label>
        <label>{tr("source")}
          <select data-testid="so-source" value={ifc?"ifc":"estimate"} onChange={ev=>{
            setIfc(ev.target.value==="ifc");setReport(undefined);
          }}>
            <option value="estimate">{t("estimate")}</option><option value="ifc">{tr("ifcQuantities")}</option>
          </select>
        </label>
      </div>
      {input&&<div className="fc-summary">
        <span>{t("planned")} · <b>{value(item?.planned)} {input.unit}</b></span>
        <span>{t("requested")} · <b>{value(item?.requested??0)} {input.unit}</b></span>
        <span>{t("basis")} · <b>{value(input.price===null?null:input.price+input.freight)}</b></span>
      </div>}
      {ifc&&<ModelSource {...{id,version,setVersion,report,setReport,line,setLine,factor,setFactor}} unit={input?.unit??""}/>}
    </div>:<>
      <label>{t("request")} *
        <select required data-testid="so-request" value={parent?.request.id??""} onChange={ev=>{
          pickRequest(ev.target.value);pick("");setTerms("");setManual({supplier:"",price:"",freight:"0"});
          setQty(quantityText(options.find(r=>r.request.id===ev.target.value)?.remaining??null));
        }}>
          <option value="">{t("chooseRequest")}</option>
          {options.map(({request:r,remaining})=><option key={r.id} value={r.id}>
            {r.code} · {r.snapshot.input.name} · {value(remaining)} {r.snapshot.input.unit} · {formatDay(r.needBy)}
          </option>)}
        </select>
      </label>
      {parent&&<div className="fc-summary">
        <span>{t("unplaced")} · <b>{value(parent.remaining)} {input?.unit}</b></span>
        <span>{t("needBy")} · {formatDay(parent.request.needBy)}</span>
        <span>{t("basis")} · {t("request")} · {value(parent.request.snapshot.rate)}</span>
        <span>{t("basis")} · {costLabel("baseRevision")} {view.bookRevision} · {value(byInput.get(parent.request.inputId)?.rate)}</span>
      </div>}
    </>}
    <label>{tr("quantity")} {input&&"("+input.unit+")"} *
      <input required inputMode="decimal" maxLength={24} data-testid="so-quantity" readOnly={ifc}
        value={ifc?quantityText(quantity):qty} onChange={ev=>setQty(ev.target.value)}/>
    </label>
    {!request&&parent&&<>
      <OfferTable {...{id,offers,choice,pick}}/>
      {choice==="manual"&&<div className="ce-grid">
        {(["supplier","price","freight"] as const).map(k=><label key={k}>{tr(k==="price"?"unitPriceVnd":k==="freight"?"freightVnd":"supplier")} *
          <input data-testid={"so-"+k} required inputMode={k==="supplier"?"text":"decimal"} maxLength={k==="supplier"?250:24}
            value={manual[k]} onChange={ev=>setManual({...manual,[k]:ev.target.value})}/></label>)}
      </div>}
      {offer?<div className="ce-tip">{offer.supplier} · {t("delivered")} · <b>{value(offer.price+offer.freight)}</b></div>:
        !choice&&<p className="muted">{t("pickOffer")}</p>}
      <label>{t("terms")}<textarea data-testid="so-terms" rows={2} maxLength={1000} value={terms} onChange={ev=>setTerms(ev.target.value)}/></label>
    </>}
    {issue&&<p role="alert" className="ce-warning">{issue}</p>}
    {snapshot&&<>
      <p className="ce-tip" role="status">{t("value")} · <b data-testid="so-value">{money(snapshot.value)}</b></p>
      {snapshot.warnings.map(w=><p className="ce-warning" key={w}>{tools.warning(w)}</p>)}
    </>}
    <label>{required?t("reason")+" *":t("internal")}
      <textarea rows={2} required={required} maxLength={1500} data-testid="so-note" value={note} onChange={ev=>setNote(ev.target.value)}/>
    </label>
  </Editor>;
}

export function OrderReview({tools,entry:e,mode,close}:Shared & {entry:Entry;mode:"approve"|"reject"|"details"}){
  const {t}=useLabels(),{t:c}=useCommon();
  const [revision]=useState(tools.view.revision);
  const [confirmed,confirm]=useState(false),[reason,explain]=useState("");
  const {id,view}=tools;
  const approve=mode==="approve";
  const preview=approve?previewSupply(view,e,e.id):null;
  const s=preview&&"snapshot" in preview?preview.snapshot:e.snapshot;
  const error=revision!==view.revision?tr("staleEstimate"):
    approve&&view.bookRevision!==e.snapshot.bookRevision?tools.issue("staleSource"):
    preview&&"error" in preview?tools.issue(preview.error):
    approve&&supplyNeedsNote(e,s.warnings)&&!e.note.trim()?tools.issue("reasonRequired"):"";
  const parent=e.kind==="order"?tools.totals.requests.find(r=>r.request.id===e.requestId):undefined;
  const source=e.kind==="request"?e.source:parent?.request.source;
  const info=<>
    <h3>{e.code} · {c(e.status)} · {formatDay(e.date)}</h3>
    <p className="muted">{costLabel("updatedBy")} · {e.author} · {formatDate(e.updatedAt)}</p>
    {e.decidedAt&&<p>{c(e.status)} · {e.decidedBy} · {formatDate(e.decidedAt)}</p>}
    <dl className="so-facts">
      <div><dt>{t("item")}</dt><dd>{[s.input.code,s.input.name].filter(Boolean).join(" · ")}</dd></div>
      <div><dt>{tr("quantity")}</dt><dd>{value(e.quantity)} {s.input.unit}</dd></div>
      <div><dt>{t("planned")}</dt><dd>{value(s.planned)}</dd></div>
      <div><dt>{t("basis")}</dt><dd>{value(s.rate)}</dd></div>
      <div><dt>{costLabel("baseRevision")}</dt><dd>{s.bookRevision}</dd></div>
      {e.kind==="request"?<div><dt>{t("needBy")}</dt><dd>{formatDay(e.needBy)}</dd></div>:<>
        <div><dt>{t("request")}</dt><dd>{parent?.request.code}</dd></div>
        <div><dt>{t("request")} · {t("basis")}</dt><dd>{value(parent?.request.snapshot.rate)}</dd></div>
        <div><dt>{t("delivery")}</dt><dd>{formatDay(e.delivery)}</dd></div>
        <div><dt>{tr("supplier")}</dt><dd>{e.supplier}</dd></div>
        <div><dt>{tr("unitPriceVnd")}</dt><dd>{value(e.price)}</dd></div>
        <div><dt>{tr("freightVnd")}</dt><dd>{value(e.freight)}</dd></div>
        <div><dt>{t("delivered")}</dt><dd>{value(e.price+e.freight)}</dd></div>
        <div><dt>{tr("source")}</dt><dd>{s.offer?priceName(s.offer):t("manual")}
          {s.offer?.versionId&&<div><a href={documentsApi.downloadUrl(id,s.offer.versionId)}>{tr("originalFile")}</a>{" "}
            {[s.offer.sheet,s.offer.row||""].filter(Boolean).join(" · ")}</div>}</dd></div>
      </>}
    </dl>
    {source&&<p><a href={reportUrl(id,source.versionId)} target="_blank" rel="noreferrer">{tr("ifcQuantities")} ↗</a>
      {" · "}{source.code} · {t("revision")} {source.revision} · {value(source.quantity)} × {value(source.usage)}</p>}
    {e.kind==="order"&&e.terms&&<p className="so-text"><b>{t("terms")}</b> · {e.terms}</p>}
    {e.note&&<p className="so-text"><b>{t("internal")}</b> · {e.note}</p>}
    {e.reason&&<p className="ce-warning so-text">{c("reason")} · {e.reason}</p>}
    <div className="ce-tip">{t("value")} · <b>{money(s.value)}</b></div>
    {s.warnings.map(w=><p key={w} className="ce-warning">{tools.warning(w)}</p>)}
    {error&&<p role="alert" className="ce-warning">{error}</p>}
  </>;
  if(mode==="details")return <Modal title={t(e.kind)} close={close}><div className="ce-body">{info}</div></Modal>;
  return <Editor title={c(approve?"review":"reject")} close={close}
    action={approve&&e.kind==="order"?t("issueOrder"):c(mode)}
    disabled={!view.admin||!!error||(approve?!confirmed:!reason.trim())}
    onSave={()=>tools.send(approve?{action:"approve",id:e.id}:{action:"reject",id:e.id,reason:reason.trim()})}>
    {info}
    {approve?!error&&<>
      {e.kind==="order"&&<p>{t("sendHint")}</p>}
      <label className="ce-check">
        <input type="checkbox" data-testid="so-confirm" checked={confirmed} onChange={ev=>confirm(ev.target.checked)}/>{c("confirm")}
      </label>
    </>:<>
      <p>{c("rejectHint")}</p>
      <label>{c("reason")}<textarea required rows={3} data-testid="so-reason" maxLength={1000} value={reason} onChange={ev=>explain(ev.target.value)}/></label>
    </>}
  </Editor>;
}
