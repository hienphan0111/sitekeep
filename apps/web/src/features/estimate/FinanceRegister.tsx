import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {fieldFinance,financeBalances,previewFinance,type FinanceEntry} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {Grid,Pager} from "./Controls";
import {money,norm} from "./calculate";
import {costLabel,tr} from "./labels";
import type {FieldTools} from "./field-tools";
import {financeChoices,type FinanceKind} from "./finance-register-form";
import {FinanceEditor,FinanceReview} from "./finance-register-dialogs";
import "./field-cert.css";
import "./finance-register.css";

type Props={tools:FieldTools;dossier:(id:string)=>void};
type Panel={mode:"edit";kind:FinanceKind;entry?:FinanceEntry}|
  {mode:"details"|"approve"|"reject";entry:FinanceEntry};
const kinds=["advance","refund","request","release"] as const;
const statuses=["draft","approved","rejected"] as const;

export function FinanceRegister(props:Props){
  return <Register key={props.tools.view.contract.id} {...props}/>;
}

function Register({tools,dossier}:Props){
  const {t}=useTranslation("coordination",{keyPrefix:"financeRegister"});
  const {t:c}=useTranslation("coordination",{keyPrefix:"fieldCert"});
  const {view}=tools;
  const [panel,open]=useState<Panel>(),[page,go]=useState(0);
  const [query,find]=useState(""),[status,filter]=useState(""),[kind,choose]=useState("");
  const rows=useMemo(()=>[...(view.finance??[])].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[view.finance]);
  const totals=useMemo(()=>fieldFinance(view),[view]);
  const balances=useMemo(()=>financeBalances(view),[view]);
  const disabled={advance:false,refund:totals.outstandingAdvance<=0,
    request:!financeChoices(balances,"request").length,release:!financeChoices(balances,"release").length};
  const codes=new Map(balances.map(b=>[b.certificate.id,b.certificate.code]));
  const requests=new Map(balances.map(b=>[b.request?.id,b.request?.code]));
  const ref=(e:FinanceEntry)=>e.kind==="request"?codes.get(e.certificateId):e.kind==="release"?requests.get(e.requestId):"";
  const search=norm(query);
  const matches=rows.filter(e=>(!kind||kind===e.kind)&&(!status||status===e.status)&&
    (!search||norm([e.code,e.title,ref(e)].join(" ")).includes(search)));
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1));
  const headers=[t("record"),t("kind"),costLabel("state"),t("value"),tr("actions")];
  function rowAmount(e:FinanceEntry){
    if(e.kind!=="request")return money(e.amount);
    if(e.status!=="draft")return money(e.value);
    const estimate=previewFinance(view,e,e.id);
    return "value" in estimate?money(estimate.value):"—";
  }
  const close=()=>open(undefined);
  const editorTools:FieldTools={...tools,send:async command=>{
    await tools.send(command);
    go(0);find("");filter("");choose("");
  }};
  const dialog={close,balances,tools:editorTools};
  return <>
    <section className="card ce-panel fc-table">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("register")}</h2>
        <span className="muted">{t("totals")}</span>
      </div>
      <dl className="fin-facts fin-totals">
        {(["outstandingAdvance","recovered","retained","released"] as const).map(key=>
          <div key={key}><dt>{t(key)}</dt><dd data-testid={"fin-"+key}>{money(totals[key])}</dd></div>)}
      </dl>
      <div className="row wrap ce-tools">
        {kinds.map(key=><button key={key} data-testid={"fin-"+key} className={key==="request"?"primary":""}
          disabled={disabled[key]} onClick={()=>open({mode:"edit",kind:key})}>{t(key)}</button>)}
      </div>
      <p className="muted">{disabled.request?t("needCert"):t("requestHint")} {disabled.release&&t("needRetention")} {!view.admin&&c("onlyAdmin")}</p>
      {!!rows.length&&<div className="row wrap ce-tools">
        <input type="search" aria-label={tr("filterNameCode")} placeholder={tr("filterNameCode")} value={query}
          onChange={ev=>{find(ev.target.value);go(0);}}/>
        <select aria-label={t("kind")} value={kind} onChange={ev=>{choose(ev.target.value);go(0);}}>
          <option value="">{t("all")}</option>
          {kinds.map(k=><option value={k} key={k}>{t(k)}</option>)}
        </select>
        <select aria-label={costLabel("state")} value={status} onChange={ev=>{filter(ev.target.value);go(0);}}>
          <option value="">{c("all")}</option>
          {statuses.map(s=><option value={s} key={s}>{c(s)}</option>)}
        </select>
      </div>}
      {!matches.length?<p>{rows.length?tr("noMatches"):t("empty")}</p>:
        <Grid label={t("register")} headers={headers}>
          {matches.slice(current*30,current*30+30).map(e=><tr key={e.id} data-testid="fin-entry">
            <td className="ce-text"><b>{e.code}</b> · {e.title}<small>{formatDay(e.date)} · {e.author}</small></td>
            <td data-label={headers[1]}>{t(e.kind)}{ref(e)&&<small>{ref(e)}</small>}</td>
            <td data-label={headers[2]}><span className={"fc-status "+e.status}>{c(e.status)}</span></td>
            <td data-label={headers[3]} className="ce-number">{rowAmount(e)}</td>
            <td><div className="fc-actions">
              <button className="small" data-testid="fin-details" onClick={()=>open({mode:"details",entry:e})}>{tr("details")}</button>
              {e.kind==="request"&&e.status==="approved"&&
                <button className="small" data-testid="fin-dossier" onClick={()=>dossier(e.id)}>{t("dossier")}</button>}
              {e.status==="draft"&&<>
                <button className="small" data-testid="fin-edit" onClick={()=>open({mode:"edit",kind:e.kind,entry:e})}>{c("edit")}</button>
                {view.admin&&(["approve","reject"] as const).map(mode=>
                  <button key={mode} className={mode==="approve"?"small primary":"small"} data-testid={"fin-"+mode}
                    onClick={()=>open({mode,entry:e})}>{c(mode)}</button>)}
              </>}
            </div></td>
          </tr>)}
        </Grid>}
      <Pager page={current} set={go} total={matches.length}/>
      {matches.some(e=>e.status==="draft")&&<p className="small muted">{c("draftValue")}</p>}
    </section>
    {panel?.mode==="edit"&&<FinanceEditor {...dialog} kind={panel.kind} entry={panel.entry} outstanding={totals.outstandingAdvance}/>}
    {panel&&panel.mode!=="edit"&&<FinanceReview {...dialog} mode={panel.mode} entry={panel.entry}/>}
  </>;
}
