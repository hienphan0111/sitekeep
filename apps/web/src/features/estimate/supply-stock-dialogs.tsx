import {useEffect,useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {addFieldQuantity,previewSupply,supplyDate,supplyNeedsNote,type SupplySnapshot} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {get} from "../../shared/api/client";
import {formatDay,formatDate} from "../../shared/lib/format";
import {groupModels} from "../coordination/boq-report";
import type {ElementRef,Plan} from "../timeline/timeline";
import {Editor,Modal} from "./Controls";
import {money,norm,value} from "./calculate";
import {indexPending,whenIndexed} from "./field-dashboard";
import {tr,costLabel} from "./labels";
import {eligibleOrders,stockElements,stockPayload,stockQuantity,stockViewer,warehouseChoices,warehouseNames,
  type Movement,type StockDraft,type StockKind} from "./supply-stock";
import type {SupplyTools} from "./supply-tools";

type Common={tools:SupplyTools;close:()=>void};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplyStock"});
const useCert=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});
const today=()=>{
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};

type Props=Common&{kind:StockKind;entry?:Movement};
function initialDraft({entry,kind,tools:{totals,view}}:Props):StockDraft{
  const issue=entry?.kind==="issue"?entry:undefined;
  const orderId=entry?.orderId??eligibleOrders(totals,kind)[0]?.order.id??"";
  const floor=supplyDate(view),now=today();
  return {code:entry?.code??"",date:entry?.date??(now<floor?floor:now),note:entry?.note??"",orderId,
    quantity:entry?String(entry.quantity):"",warehouse:entry?.warehouse??(kind==="receipt"?"":warehouseChoices(totals,kind,orderId)[0]??""),
    storey:issue?.storey??"",zone:issue?.zone??"",versionId:issue?.link?.versionId??"",guid:issue?.link?.guid??""};
}

function Preview({tools,snapshot:s}:{tools:SupplyTools;snapshot:SupplySnapshot}){
  const {t}=useLabels();
  return <>
    <dl className="ss-facts" data-testid="stock-preview">
      <div><dt>{t("before")}</dt><dd>{value(s.before)} {s.input.unit}</dd></div>
      <div><dt>{t("delta")}</dt><dd>{value(s.delta)} {s.input.unit}</dd></div>
      <div><dt>{t("after")}</dt><dd>{value(addFieldQuantity(s.before!,s.delta!))} {s.input.unit}</dd></div>
      <div><dt>{t("value")}</dt><dd>{money(s.value)}</dd></div>
    </dl>
    {s.warnings.map(w=><p className="ce-warning" role="status" key={w}>{tools.warning(w)}</p>)}
  </>;
}

export function StockReview({tools,close,mode,entry:e}:Common&{mode:"details"|"approve"|"reject";entry:Movement}){
  const {view,totals}=tools;
  const {t}=useLabels(),{t:c}=useCert();
  const [revision]=useState(view.revision);
  const [confirmed,confirm]=useState(false),[reason,explain]=useState("");
  const approve=mode==="approve";
  const order=totals.orders.find(r=>r.order.id===e.orderId)?.order;
  const check=approve?previewSupply(view,e,e.id):undefined;
  const snapshot=check&&"snapshot" in check?check.snapshot:e.snapshot;
  const error=revision!==view.revision?t("stale"):check&&"error" in check?tools.issue(check.error):
    approve&&e.kind==="count"&&snapshot.before!==e.snapshot.before?tools.issue("staleCount"):
    approve&&!e.note.trim()&&supplyNeedsNote(e,snapshot.warnings)?tools.issue("reasonRequired"):"";
  const info=<>
    <h3>{e.code} · {t(e.kind)} · {c(e.status)}</h3>
    <p>{formatDay(e.date)} · {order?.code} · {order?.supplier} · {e.warehouse}</p>
    <p>{snapshot.input.code} · {snapshot.input.name} · <b>{value(e.quantity)} {snapshot.input.unit}</b></p>
    {e.kind==="issue"&&<p>{e.storey} · {e.zone} {e.link&&
      <a href={stockViewer(tools.id,e.link)} target="_blank" rel="noopener noreferrer">{t("view")} · {e.link.guid} ↗</a>}</p>}
    {e.note&&<p className="ss-notes">{e.note}</p>}
    <Preview tools={tools} snapshot={snapshot}/>
    <p className="muted">{costLabel("updatedBy")} · {e.author} · {formatDate(e.updatedAt)}</p>
    {e.decidedAt&&<p>{c(e.status)} · {e.decidedBy} · {formatDate(e.decidedAt)}</p>}
    {e.reason&&<p className="ss-notes ce-warning">{c("reason")} · {e.reason}</p>}
    {error&&<p className="ce-warning" role="alert">{error}</p>}
  </>;
  if(mode==="details")return <Modal title={tr("details")} close={close}><div className="ce-body">{info}</div></Modal>;
  return <Editor title={c(approve?"review":"reject")} close={close} action={c(mode)}
    disabled={!view.admin||!!error||(approve?!confirmed:!reason.trim())}
    onSave={()=>tools.send(approve?{action:"approve",id:e.id}:{action:"reject",id:e.id,reason:reason.trim()})}>
    {info}
    {approve?!error&&<label className="ce-check">
      <input type="checkbox" data-testid="stock-confirm" checked={confirmed} onChange={ev=>confirm(ev.target.checked)}/>{c("confirm")}
    </label>:<>
      <p className="ce-warning">{c("rejectHint")}</p>
      <label>{c("reason")}<textarea data-testid="stock-reason" required rows={3} maxLength={1000}
        value={reason} onChange={ev=>explain(ev.target.value)}/></label>
    </>}
  </Editor>;
}

function useIfcElements(id:string,versionId:string){
  const [plan,set]=useState<{version:string;elements:ElementRef[]}>();
  const [error,fail]=useState("");
  const [pending,mark]=useState(false);
  const [tick,reload]=useState(0);
  const {t}=useTranslation("coordination",{keyPrefix:"fieldDashboard"});
  useEffect(()=>{
    set(undefined);fail("");mark(false);
    if(!versionId)return;
    const controller=new AbortController(),{signal}=controller;
    const pause=(ms:number)=>new Promise<void>((resolve,reject)=>{
      mark(true);
      const stop=()=>{window.clearTimeout(timer);reject(signal.reason);};
      const timer=window.setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},ms);
      signal.addEventListener("abort",stop,{once:true});
    });
    void whenIndexed(()=>get<Plan>("/projects/"+id+"/timeline/"+versionId,{signal}),signal,pause)
      .then(result=>{if(!signal.aborted)set({version:versionId,elements:result.elements});},
        e=>{if(!signal.aborted)fail(indexPending(e)?t("indexing"):(e as Error).message);});
    return ()=>controller.abort();
  },[id,versionId,t,tick]);
  return {elements:plan?.version===versionId?plan.elements:null,error,retry:()=>reload(n=>n+1),pending};
}

export function StockEditor(props:Props){
  const {kind,entry,tools,close}=props;
  const {view,id,totals}=tools;
  const {t}=useLabels(),{t:c}=useCert();
  const {t:m}=useTranslation("coordination",{keyPrefix:"fieldDashboard"});
  const [revision]=useState(view.revision);
  const [d,set]=useState(()=>initialDraft(props));
  const [filter,find]=useState("");
  const floor=supplyDate(view);
  const orders=useMemo(()=>eligibleOrders(totals,kind,entry?.orderId),[totals,kind,entry]);
  const row=orders.find(r=>r.order.id===d.orderId);
  const warehouses=kind==="receipt"?warehouseNames(totals.stocks.map(r=>r.warehouse)):
    warehouseChoices(totals,kind,d.orderId,d.orderId===entry?.orderId?entry?.warehouse:undefined);
  const onHand=totals.stocks.find(r=>r.order.id===d.orderId&&norm(r.warehouse)===norm(d.warehouse))?.stock??0;
  const issue=kind==="issue";
  const models=useLoad(()=>issue?api.modelVersions(id):Promise.resolve([]),[id,issue]);
  const versions=useMemo(()=>groupModels(models.data??[]).flat(),[models.data]);
  const version=versions.find(v=>v.id===d.versionId);
  const {elements,error,retry,pending}=useIfcElements(id,version?.id??"");
  const {options,limited}=useMemo(()=>stockElements(elements??[],filter,d.guid),[elements,filter,d.guid]);
  const selected=options.find(el=>el.guid===d.guid);
  const modelMissing=!!d.versionId&&!selected;
  const payload=stockPayload(kind,d);
  const check=useMemo(()=>payload&&!modelMissing?previewSupply(view,payload,entry?.id):null,
    [view,kind,d,entry,modelMissing]);
  const snapshot=check&&"snapshot" in check?check.snapshot:undefined;
  const required=!!(payload&&snapshot&&supplyNeedsNote(payload,snapshot.warnings));
  const problem=revision!==view.revision?t("stale"):d.date&&d.date<floor?tools.issue("date"):
    d.quantity.trim()&&stockQuantity(d.quantity,kind)===null?t("invalidQuantity"):
    check&&"error" in check?tools.issue(check.error):"";
  async function save(){
    if(!problem&&payload&&snapshot)await tools.send({action:"save",id:entry?.id,payload});
  }
  return <Editor title={t(kind)} close={close} disabled={!snapshot||!!problem||(required&&!d.note.trim())}
    action={c("save")} onSave={save}>
    <div className="ss-pair">
      <label>{t("code")} *<input required data-testid="stock-code" maxLength={80} value={d.code}
        onChange={ev=>set({...d,code:ev.target.value})}/></label>
      <label>{tr("date")} *<input type="date" required min={floor} data-testid="stock-date" value={d.date}
        onChange={ev=>set({...d,date:ev.target.value})}/></label>
    </div>
    <label>{t("order")} *
      <select value={d.orderId} required data-testid="stock-order" onChange={ev=>{
        const orderId=ev.target.value;
        set({...d,orderId,warehouse:kind==="receipt"?d.warehouse:warehouseChoices(totals,kind,orderId)[0]??"",quantity:""});
      }}>
        {orders.map(({order})=><option key={order.id} value={order.id}>
          {order.code} · {order.snapshot.input.name} · {order.supplier} · {order.snapshot.input.unit}
        </option>)}
      </select>
    </label>
    {row&&<p className="ce-tip">{row.order.code} · {row.order.snapshot.input.name} · {row.order.supplier}<br/>
      {t(kind==="receipt"?"toReceive":"before")} · <b>{value(kind==="receipt"?row.remaining:onHand)} {row.order.snapshot.input.unit}</b>
    </p>}
    <div className="ss-pair">
      <label>{t("warehouse")} *
        {kind==="receipt"?<>
          <input required list="stock-warehouses" maxLength={250} value={d.warehouse} data-testid="stock-warehouse"
            onChange={ev=>set({...d,warehouse:ev.target.value})}/>
          <datalist id="stock-warehouses">{warehouses.map(name=><option key={name} value={name}/>)}</datalist>
        </>:<select required value={d.warehouse} data-testid="stock-warehouse" onChange={ev=>set({...d,warehouse:ev.target.value,quantity:""})}>
          {warehouses.map(name=><option key={name}>{name}</option>)}
        </select>}
      </label>
      <label>{kind==="count"?t("physical"):tr("quantity")} *
        <input required inputMode="decimal" maxLength={24} data-testid="stock-quantity" value={d.quantity}
          onChange={ev=>set({...d,quantity:ev.target.value})}/>
      </label>
    </div>
    <p className="small muted">{t(kind==="count"?"countHint":"amountHint")}</p>
    {issue&&<>
      <label>{t("model")}
        <select value={d.versionId} data-testid="stock-version" onChange={ev=>{
          find("");set({...d,versionId:ev.target.value,guid:"",storey:""});
        }}>
          <option value="">{t("manual")}</option>
          {d.versionId&&!version&&<option disabled value={d.versionId}>{d.versionId}</option>}
          {versions.map(v=><option key={v.id} value={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
        </select>
      </label>
      {models.error?<p role="alert" className="ce-warning">{models.error} <button type="button" onClick={models.reload}>{tr("retry")}</button></p>:
        !models.data?<p role="status">{m("loading")}</p>:d.versionId&&!version?<p role="alert" className="ce-warning">{tools.issue("model")}</p>:
        !versions.length&&<p className="small muted">{m("empty")}</p>}
      {version&&(error?<p role="alert" className="ce-warning">{error} <button type="button" onClick={retry}>{tr("retry")}</button></p>:
        !elements?<p role="status">{m(pending?"preparing":"loading")}</p>:<>
          <label>{t("searchElement")}
            <input type="search" data-testid="stock-find-element" value={filter} onChange={ev=>find(ev.target.value)}/>
          </label>
          <label>{t("element")} *
            <select data-testid="stock-element" required value={selected?.guid??""} onChange={ev=>{
              const picked=options.find(r=>r.guid===ev.target.value);
              set({...d,guid:picked?.guid??"",storey:picked?.storey?.trim()??""});
            }}>
              <option value="">{t("choose")}</option>
              {options.map(e=><option value={e.guid} key={e.guid}>
                {[e.storey,e.name,e.ifcClass,e.guid].filter(Boolean).join(" · ")}
              </option>)}
            </select>
          </label>
          {limited&&<p className="small muted">{t("firstHundred")}</p>}
          {!options.length&&<p className="small muted">{tr("noMatches")}</p>}
          {d.guid&&!selected&&<p className="ce-warning" role="alert">{tools.issue("model")}</p>}
          {selected&&<p><a href={stockViewer(id,{versionId:version.id,guid:selected.guid})} target="_blank" rel="noopener noreferrer">
            {t("view")} · {selected.guid} ↗</a></p>}
        </>)}
      <div className="ss-pair">
        <label>{t("storey")} *<input required maxLength={250} data-testid="stock-storey"
          readOnly={!!selected?.storey?.trim()} value={d.storey} onChange={ev=>set({...d,storey:ev.target.value})}/></label>
        <label>{t("zone")} *<input required maxLength={250} data-testid="stock-area" value={d.zone}
          onChange={ev=>set({...d,zone:ev.target.value})}/></label>
      </div>
    </>}
    {snapshot&&<Preview tools={tools} snapshot={snapshot}/>}
    {problem&&<p role="alert" className="ce-warning">{problem}</p>}
    <label>{required?t("basis")+" *":tr("note")}
      <textarea rows={2} data-testid="stock-note" maxLength={1500} value={d.note} required={required}
        onChange={ev=>set({...d,note:ev.target.value})}/>
    </label>
  </Editor>;
}
