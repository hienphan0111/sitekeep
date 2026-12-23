import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {financeBalances,previewField,type ExecutionView} from "@sitekeep/shared";
import {formatDate,formatDay,formatNumber} from "../../shared/lib/format";
import {Editor,Grid,Modal,Pager} from "./Controls";
import {money,norm} from "./calculate";
import {costLabel,tr} from "./labels";
import {type Certificate,type Payment} from "./field-cert";
import type {FieldTools} from "./field-tools";
import {FieldForm} from "./field-cert-form";
import {certificateHeld,InspectionLinks,siteHeld} from "./field-inspections";
import "./field-cert.css";

type RecordItem=Certificate|Payment;
type Props={tools:FieldTools;mode:"certificates"|"payments"};
type Panel={mode:"edit";entry?:RecordItem}|{mode:"details"|"approve"|"reject";entry:RecordItem};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"fieldCert"});
const period=(c:Certificate)=>formatDay(c.start)+" – "+formatDay(c.end);
const amount=(e:RecordItem)=>money(e.kind==="payment"?e.amount:e.value);
const statuses=["draft","approved","rejected"] as const;

export function FieldCertificates(props:Props){
  return <Register key={props.tools.view.contract.id+props.mode} {...props}/>;
}

function Register({tools,mode}:Props){
  const {t}=useLabels();
  const {view}=tools;
  const payments=mode==="payments";
  const [panel,open]=useState<Panel>();
  const [page,go]=useState(0);
  const [query,find]=useState(""),[status,filter]=useState("");
  const rows=useMemo(()=>view.entries.filter((e):e is RecordItem=>e.kind===(payments?"payment":"certificate"))
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[view.entries,payments]);
  const balances=useMemo(()=>financeBalances(view),[view]);
  const codes=new Map(balances.map(b=>[b.certificate.id,b.certificate.code]));
  const available=balances.some(b=>b.due>0);
  const matches=rows.filter(e=>(!status||e.status===status) &&
    norm([e.code,e.title,e.kind==="payment"?codes.get(e.certificateId):""].join(" ")).includes(norm(query)));
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1));
  const headers=[t(payments?"payment":"certificate"),t("period"),costLabel("state"),t(payments?"amount":"certified"),tr("actions")];
  const close=()=>open(undefined);
  const fieldTools:FieldTools={...tools,send:async command=>{
    await tools.send(command);
    find("");filter("");go(0);
  }};
  return <>
    <section className="card ce-panel fc-table">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t(mode)} · {rows.length}</h2>
        <button className="primary" data-testid={payments?"field-pay-new":"field-cert-new"} disabled={payments&&!available}
          onClick={()=>open({mode:"edit"})}>{t(payments?"payNew":"certNew")}</button>
      </div>
      <p className="muted">{t(payments?"invoiceHint":"certHint")} {!view.admin&&t("onlyAdmin")}</p>
      {payments&&!available&&<p className="ce-tip">{t("noDue")}</p>}
      {!!rows.length&&<div className="row wrap ce-tools">
        <input type="search" aria-label={tr("filterNameCode")} placeholder={tr("filterNameCode")} value={query}
          onChange={e=>{find(e.target.value);go(0);}}/>
        <select aria-label={costLabel("state")} value={status} onChange={e=>{filter(e.target.value);go(0);}}>
          <option value="">{t("all")}</option>
          {statuses.map(key=><option key={key} value={key}>{t(key)}</option>)}
        </select>
      </div>}
      {!matches.length?<p>{rows.length?tr("noMatches"):t(payments?"payEmpty":"certEmpty")}</p>:
        <Grid label={t(mode)} headers={headers}>
          {matches.slice(30*current,30*current+30).map(e=><tr key={e.id} data-testid="field-entry">
            <td className="ce-text"><b>{e.code}</b> · {e.title}<small className="muted">{formatDay(e.date)} · {e.author}</small></td>
            <td data-label={headers[1]}>{e.kind==="payment"?codes.get(e.certificateId):period(e)}</td>
            <td data-label={headers[2]}><span className={"fc-status "+e.status}>{t(e.status)}</span></td>
            <td className="ce-number" data-label={headers[3]}>{amount(e)}</td>
            <td><div className="row wrap fc-actions">
              <button className="small" data-testid="field-details" onClick={()=>open({mode:"details",entry:e})}>{tr("details")}</button>
              {e.status==="draft"&&<>
                <button className="small" data-testid="field-edit" disabled={e.restrictedInspections} onClick={()=>open({mode:"edit",entry:e})}>{t("edit")}</button>
                {view.admin&&<>
                  <button className="small primary" data-testid="field-approve" onClick={()=>open({mode:"approve",entry:e})}>{t("approve")}</button>
                  <button className="small" data-testid="field-reject" onClick={()=>open({mode:"reject",entry:e})}>{t("reject")}</button>
                </>}
              </>}
            </div></td>
          </tr>)}
        </Grid>}
      <Pager page={current} set={go} total={matches.length}/>
      {matches.some(e=>e.status==="draft")&&<p className="small muted">{t("draftValue")}</p>}
    </section>
    {payments&&!!balances.length&&<Balances balances={balances} open={open}/>}
    {panel?.mode==="edit"&&<FieldForm tools={fieldTools} payments={payments} entry={panel.entry} close={close}/>}
    {panel&&panel.mode!=="edit"&&<Review tools={fieldTools} panel={panel} close={close}/>}
  </>;
}

function Balances({balances,open}:{balances:ReturnType<typeof financeBalances>;open:(panel:Panel)=>void}){
  const {t}=useLabels();
  const [page,go]=useState(0);
  const headers=[t("period"),t("certified"),t("paid"),t("offset"),t("due")];
  return <section className="card ce-panel fc-table">
    <h2>{t("balances")}</h2>
    <Grid label={t("balances")} headers={headers}>
      {balances.slice(page*30,page*30+30).map(({certificate:c,paid,due})=>
        <tr key={c.id} data-testid="field-balance"><td>
          <button className="small" onClick={()=>open({mode:"details",entry:c})}>{c.code}</button> · {period(c)}
        </td>
          <td className="ce-number" data-label={headers[1]}>{money(c.value)}</td>
          <td className="ce-number" data-label={headers[2]}>{money(paid)}</td>
          <td className="ce-number" data-label={headers[3]}>{money(c.value!-paid-due)}</td>
          <td className="ce-number" data-label={headers[4]}><strong>{money(due)}</strong></td>
        </tr>)}
    </Grid>
    <Pager page={page} set={go} total={balances.length}/>
  </section>;
}

function Review({tools,panel,close}:{tools:FieldTools;panel:Exclude<Panel,{mode:"edit"}>;close:()=>void}){
  const {t}=useLabels();
  const {view}=tools;
  const {t:qa}=useTranslation("coordination",{keyPrefix:"siteField"});
  const {entry:e,mode}=panel;
  const [confirmed,check]=useState(false);
  const [reason,explain]=useState("");
  const preview=mode==="approve"?previewField(view,e,e.id):undefined;
  const error=preview&&"error" in preview?tools.issue(preview.error):"";
  const certificate=e.kind==="payment"?view.entries.find((x):x is Certificate=>x.kind==="certificate"&&x.id===e.certificateId):e;
  const held=e.kind==="certificate"?certificateHeld(tools.site,e.inspectionIds):siteHeld(tools.site,certificate?.inspectionIds);
  const shown=preview&&"value" in preview?money(preview.value):amount(e);
  const info=<>
    <h3>{e.code} · {e.title}</h3>
    <p>{t(e.status)} · {formatDay(e.date)} · {e.kind==="certificate"?period(e):t("certificate")+" "+certificate?.code}</p>
    <p className="muted">{costLabel("updatedBy")} · {e.author} · {formatDate(e.updatedAt)}</p>
    {e.note&&<p>{e.note}</p>}
    {e.decidedAt&&<p>{t(e.status)} · {e.decidedBy} · {formatDate(e.decidedAt)}</p>}
    {e.reason&&<p className="ce-warning">{t("reason")} · {e.reason}</p>}
    <div className="ce-tip">{view.contract.content.party||view.contract.title} · {t(e.kind==="certificate"?"certified":"amount")} · <b>{shown}</b></div>
    {certificate?.restrictedInspections&&<p className="ce-warning">{qa("access")}</p>}
    <InspectionLinks site={tools.site} ids={certificate?.inspectionIds}/>
    {e.kind==="certificate"?<DetailLines view={view} entry={e}/>:<p>{t("invoiceHint")}</p>}
  </>;
  if(mode==="details")return <Modal wide={e.kind==="certificate"} title={t(e.kind)} close={close}>
    <div className="ce-body">{info}</div>
  </Modal>;
  const approve=mode==="approve";
  return <Editor wide={e.kind==="certificate"} close={close} title={t(approve?"review":"reject")} action={t(mode)}
    disabled={!view.admin||(approve?!!error||held||!confirmed:!reason.trim())}
    onSave={()=>tools.send(approve?{action:"approve",id:e.id}:{action:"reject",id:e.id,reason:reason.trim()})}>
    {info}
    {approve?error?<p className="ce-warning" role="alert">{error}</p>:
      <label className="ce-check"><input type="checkbox" data-testid="field-confirm" disabled={held} checked={confirmed}
        onChange={ev=>check(ev.target.checked)}/>{t("confirm")}</label>:
      <>
        <p className="ce-warning">{t("rejectHint")}</p>
        <label>{t("reason")}<textarea required rows={3} data-testid="field-reason" maxLength={1000} value={reason} onChange={ev=>explain(ev.target.value)}/></label>
      </>}
  </Editor>;
}

function DetailLines({view,entry}:{view:ExecutionView;entry:Certificate}){
  const {t}=useLabels();
  const [page,go]=useState(0);
  const scopes=new Map(view.contract.content.scopes.map(g=>[g.id,g.name]));
  const lines=new Map(view.lines.map(l=>[l.id,l]));
  const headers=[tr("workName"),t("thisPeriod"),tr("unitPrice"),t("direct")];
  return <div className="fc-table">
    <Grid label={t("certificate")} headers={headers}>
      {entry.quantities.slice(page*30,page*30+30).map(q=>{
        const line=lines.get(q.id);
        return <tr key={q.id}>
          <td className="ce-text">{line?<><b>{line.code}</b> · {line.name}<small>{scopes.get(line.group)}</small></>:q.id}</td>
          <td className="ce-number" data-label={headers[1]}>{formatNumber(q.quantity,{maximumFractionDigits:15})} {line?.unit}</td>
          <td className="ce-number" data-label={headers[2]}>{line?formatNumber(line.rate,{maximumFractionDigits:6}):"—"}</td>
          <td className="ce-number" data-label={headers[3]}>{line?money(q.quantity*line.rate):"—"}</td>
        </tr>;
      })}
    </Grid>
    <Pager page={page} set={go} total={entry.quantities.length}/>
  </div>;
}
