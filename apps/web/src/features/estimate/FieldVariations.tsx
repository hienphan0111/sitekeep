import {financeCutoff} from "@sitekeep/shared";
import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {addFieldQuantity,previewField,type CostLine,type ExecutionView,type FieldPreview} from "@sitekeep/shared";
import {formatDate,formatDay,formatNumber,formatPercent} from "../../shared/lib/format";
import {Editor,Grid,Modal,Pager} from "./Controls";
import {norm,uuid} from "./calculate";
import {tr} from "./labels";
import type {FieldTools} from "./field-tools";
import {budgetItems,budgetPosition,earliestChange,impactRows,type ChangeEntry,type Variation} from "./field-variation";
import "./field-variation.css";

type Props={tools:FieldTools;mode:"variations"|"budget"};
type Panel={type:"new"}|{type:"details"|"edit"|"approve"|"reject";entry:ChangeEntry};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"fieldVariation"});
const number=(n:number)=>formatNumber(n,{maximumFractionDigits:15});
const money=(n:number)=>formatNumber(n,{maximumFractionDigits:0});
const signed=(n:number)=>formatNumber(n,{maximumFractionDigits:6,signDisplay:"exceptZero"});
const amount=(n:number)=>formatNumber(n,{maximumFractionDigits:0,signDisplay:"exceptZero"});
const pageSize=15;
const scopeNames=(v:ExecutionView)=>new Map(v.contract.content.scopes.map(g=>[g.id,g.name]));

export function FieldVariations({tools,mode}:Props){
  return mode==="variations"?<Changes tools={tools}/>:<Budget tools={tools}/>;
}

function Margin({limit,committed}:{limit:number|null;committed:number}){
  const {t}=useLabels();
  const {margin,ratio}=budgetPosition(limit,committed);
  return <div className={"fv-margin"+(margin!==null&&margin<0?" ce-warn":"")} data-testid="budget-margin">
    {margin===null?<span>{t("unset")}</span>:<>
      <strong>{margin<0?t("over"):t("room")} · {money(Math.abs(margin))} đ</strong>
      {ratio!==null&&<div className="fv-util">
        <progress max={1} value={Math.min(1,ratio)} aria-label={t("used")}/><span>{formatPercent(ratio,1)}</span>
      </div>}
    </>}
  </div>;
}

function Changes({tools}:{tools:FieldTools}){
  const {view:v}=tools;
  const {t}=useLabels();
  const [panel,open]=useState<Panel>();
  const [status,filter]=useState("");
  const [page,go]=useState(0);
  const close=()=>open(undefined);
  const all=v.entries.filter((r):r is ChangeEntry=>r.kind==="variation").reverse();
  const list=all.filter(e=>!status||e.status===status);
  const current=Math.min(page,Math.max(0,Math.ceil(list.length/pageSize)-1));
  return <section className="card ce-panel fv">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("title")} · {all.length}</h2>
      <select aria-label={t("status")} value={status} onChange={e=>{filter(e.target.value);go(0);}}>
        <option value="">{t("all")}</option>
        {(["draft","approved","rejected"] as const).map(s=><option value={s} key={s}>{t(s)} · {all.filter(r=>r.status===s).length}</option>)}
      </select>
      <button type="button" className="primary" data-testid="variation-new" onClick={()=>open({type:"new"})}>{t("create")}</button>
    </div>
    <div className="fv-summary">
      <div><span>{t("baseline")}</span><strong>{money(v.contract.total)} đ</strong></div>
      <div><span>{t("sum")}</span><strong data-testid="variation-total">{amount(v.revised-v.contract.total)} đ</strong></div>
      <Margin limit={v.budget} committed={v.revised}/>
    </div>
    <p className="muted">{t("effect")} {!v.admin&&t("admin")}</p>
    {!all.length?<p>{t("none")}</p>:!list.length?<p>{tr("noMatches")}</p>:<>
      <div className="fv-entries">{list.slice(current*pageSize,(current+1)*pageSize).map(entry=>{
        const draft=entry.status==="draft";
        const preview=draft?previewField(v,entry,entry.id):null;
        const delta=preview?("error" in preview?null:preview.value):entry.value;
        return <div key={entry.id} className="fv-entry" data-testid="variation-row">
          <div>
            <strong>{entry.code} · {entry.title}</strong>
            <div className="muted small">{formatDay(entry.date)} · {entry.author}</div>
          </div>
          <div className="fv-amount">
            <span className={"fv-status "+entry.status}>{t(entry.status)}</span>
            <strong>{delta===null?(draft?t("check"):"—"):amount(delta)+" đ"}</strong>
          </div>
          <div className="row wrap">
            <button type="button" className="small" data-testid="variation-details" onClick={()=>open({type:"details",entry})}>{tr("details")}</button>
            {draft&&<button type="button" className="small" data-testid="variation-edit" onClick={()=>open({type:"edit",entry})}>{t("edit")}</button>}
            {draft&&v.admin&&<>
              <button type="button" className="small" data-testid="variation-reject" onClick={()=>open({type:"reject",entry})}>{t("reject")}</button>
              <button type="button" className="small primary" data-testid="variation-approve" onClick={()=>open({type:"approve",entry})}>{t("approve")}</button>
            </>}
          </div>
        </div>;
      })}</div>
      <Pager page={current} set={go} total={list.length} size={pageSize}/>
      {list.some(r=>r.status==="draft")&&<p className="muted small">{t("pending")}</p>}
    </>}
    {panel&&(panel.type==="new"||panel.type==="edit"?
      <Proposal tools={tools} original={panel.type==="edit"?panel.entry:undefined} close={close} saved={()=>{go(0);filter("");}}/>:
      <Review tools={tools} mode={panel.type} entry={panel.entry} close={close}/>)}
  </section>;
}

function Preview({tools,result}:{tools:FieldTools;result:FieldPreview}){
  const {t}=useLabels();
  if("error" in result)return <p className="ce-warning" role="status">{tools.issue(result.error)}</p>;
  return <div className="fv-summary" data-testid="variation-preview" role="status">
    <div><span>{t("impact")}</span><strong>{amount(result.value)} đ</strong></div>
    <div><span>{t("revised")}</span><strong>{money(result.revised)} đ</strong></div>
    <Margin limit={tools.view.budget} committed={result.revised}/>
  </div>;
}

function Review({tools,entry,mode,close}:{tools:FieldTools;entry:ChangeEntry;mode:"details"|"approve"|"reject";close:()=>void}){
  const {t}=useLabels();
  const [reason,explain]=useState("");
  const [confirm,check]=useState(false);
  const scope=scopeNames(tools.view);
  const preview=entry.status==="draft"?previewField(tools.view,entry,entry.id):null;
  const body=<>
    <h3>{entry.code} · {entry.title}</h3>
    <p>{formatDay(entry.date)} · {t(entry.status)} · {t("issued")} · {entry.author} · {formatDate(entry.updatedAt)}</p>
    <p className="fv-text">{entry.note}</p>
    <Grid label={t("details")} headers={[tr("section"),tr("workName"),tr("unitShort"),t("delta"),tr("unitPrice"),t("direct")]}>
      {impactRows(tools.view.lines,entry).map(r=><tr key={r.id}>
        <td>{scope.get(r.group)}</td><td className="ce-text">{r.code} · {r.name}<small>{r.added?t("add"):t("changed")}</small></td>
        <td>{r.unit}</td><td className="ce-number">{signed(r.quantity)}</td><td className="ce-number">{number(r.rate)}</td>
        <td className="ce-number">{amount(r.direct)}</td>
      </tr>)}
    </Grid>
    {preview?<Preview tools={tools} result={preview}/>:<>
      {entry.value!==null&&<strong>{t("impact")} · {amount(entry.value)} đ</strong>}
      <p>{entry.decidedBy} · {entry.decidedAt&&formatDate(entry.decidedAt)}</p>
      {entry.reason&&<p className="ce-warning fv-text">{t("reason")} · {entry.reason}</p>}
    </>}
  </>;
  if(mode==="details")return <Modal close={close} wide title={t("details")}>
    <div className="ce-body">{body}</div>
    <footer className="row wrap"><span className="spacer"/><button type="button" onClick={close}>{tr("close")}</button></footer>
  </Modal>;
  return <Editor title={t(mode)} action={t(mode)} close={close} wide
    disabled={mode==="approve"?(!confirm||!preview||"error" in preview):!reason.trim()}
    onSave={()=>tools.send(mode==="approve"?{action:"approve",id:entry.id}:{action:"reject",id:entry.id,reason:reason.trim()})}>
    {body}
    {mode==="approve"?<label className="ce-check">
      <input type="checkbox" data-testid="variation-confirm" checked={confirm} onChange={e=>check(e.target.checked)}/>{t("lock")}
    </label>:<label>{t("reason")}<textarea data-testid="variation-reason" value={reason} required rows={2} maxLength={1000}
      onChange={e=>explain(e.target.value)}/></label>}
  </Editor>;
}

function Proposal({tools,original,close,saved}:{tools:FieldTools;original?:ChangeEntry;close:()=>void;saved:()=>void}){
  const {t}=useLabels();
  const v=tools.view,scopes=v.contract.content.scopes;
  const minimum=earliestChange(financeCutoff(v),v.entries);
  const [p,set]=useState<Variation>(()=>{
    const d=new Date();
    const today=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
    return {kind:"variation",date:original?.date??(minimum>today?minimum:today),code:original?.code??"",title:original?.title??"",
      note:original?.note??"",changes:original?.changes??[],additions:original?.additions??[]};
  });
  const [search,find]=useState("");
  const scope=useMemo(()=>scopeNames(v),[v]);
  const rows=useMemo(()=>new Map(v.lines.map(l=>[l.id,l])),[v.lines]);
  const matches=useMemo(()=>{
    const term=norm(search),chosen=new Set(p.changes.map(r=>r.id));
    return v.lines.filter(l=>!chosen.has(l.id)&&norm([l.code,l.name,scope.get(l.group)].join(" ")).includes(term));
  },[v.lines,p.changes,search,scope]);
  const preview=useMemo(()=>previewField(v,p,original?.id),[v,p,original]);
  const update=(l:CostLine,patch:Partial<CostLine>)=>set({...p,additions:p.additions.map(r=>r.id===l.id?{...l,...patch}:r)});
  const changed=!!(p.changes.length||p.additions.length);
  return <Editor wide title={original?t("edit"):t("create")} close={close} action={t("save")} disabled={"error" in preview}
    onSave={async()=>{await tools.send({action:"save",id:original?.id,payload:p});saved();}}>
    <div className="ce-grid">
      <label>{t("code")}<input required maxLength={80} data-testid="variation-code" value={p.code} onChange={e=>set({...p,code:e.target.value})}/></label>
      <label>{t("name")}<input required maxLength={250} data-testid="variation-title" value={p.title} onChange={e=>set({...p,title:e.target.value})}/></label>
      <label>{tr("date")}<input required type="date" min={minimum} data-testid="variation-date" value={p.date} onChange={e=>set({...p,date:e.target.value})}/></label>
    </div>
    <label>{t("note")}<textarea required maxLength={1500} rows={2} data-testid="variation-note" value={p.note} onChange={e=>set({...p,note:e.target.value})}/></label>
    <div className="fv-picker">
      <label>{tr("searchWork")}<input type="search" value={search} onChange={e=>find(e.target.value)}/></label>
      <label>{t("addLine")} · {matches.length}
        <select value="" data-testid="variation-line" onChange={e=>{
          const id=e.target.value;
          if(id){set({...p,changes:[...p.changes,{id,quantity:0}]});find("");}
        }}>
          <option value="">{tr("select")}</option>
          {matches.slice(0,300).map(l=><option key={l.id} value={l.id}>{scope.get(l.group)} · {l.code} · {l.name} · {l.unit}</option>)}
        </select>
      </label>
      <button type="button" data-testid="variation-add" onClick={()=>set({...p,additions:[...p.additions,
        {id:uuid(),group:scopes[0]!.id,code:"",name:"",unit:"",quantity:1,rate:0}]})}>{t("addNew")}</button>
    </div>
    {!!p.changes.length&&<>
      <p className="muted">{t("help")}</p>
      {p.changes.map(c=>{
        const l=rows.get(c.id)!;
        const revised=addFieldQuantity(l.quantity,c.quantity);
        return <div key={l.id} className="fv-change">
          <div><strong>{l.code} · {l.name}</strong>
            <small>{scope.get(l.group)} · {number(l.rate)} đ/{l.unit}</small>
            <small>{t("current")} · {number(l.quantity)} {l.unit} · {t("accepted")} · {number(l.accepted)} {l.unit}</small>
          </div>
          <label>{t("delta")} ({l.unit})
            <input required type="number" step="0.000001" min={-1e12} max={1e12} data-testid="variation-delta"
              defaultValue={c.quantity||""} onChange={e=>{
                const quantity=Number(e.target.value);
                set({...p,changes:p.changes.map(item=>item.id===l.id?{...item,quantity}:item)});
              }}/>
          </label>
          <div className={revised<l.accepted?"ce-warn":""}>
            <small>{t("adjustment")} · {number(revised)} {l.unit}</small><b>{amount(c.quantity*l.rate)} đ</b>
          </div>
          <button type="button" className="small" onClick={()=>set({...p,changes:p.changes.filter(r=>r.id!==l.id)})}>{tr("remove")}</button>
        </div>;
      })}
    </>}
    {!!p.additions.length&&<p className="muted">{t("workLimit")}</p>}
    {p.additions.map(l=><div className="fv-addition" key={l.id}>
      <div className="ce-grid">
        <label>{tr("section")}<select data-testid="variation-group" value={l.group} onChange={e=>update(l,{group:e.target.value})}>
          {scopes.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
        <label>{tr("workCode")}<input data-testid="variation-code-new" required maxLength={100} value={l.code} onChange={e=>update(l,{code:e.target.value})}/></label>
        <label>{tr("workName")}<input data-testid="variation-name" required maxLength={1000} value={l.name} onChange={e=>update(l,{name:e.target.value})}/></label>
        <label>{tr("unit")}<input data-testid="variation-unit" required maxLength={50} value={l.unit} onChange={e=>update(l,{unit:e.target.value})}/></label>
        <label>{tr("quantity")}<input data-testid="variation-quantity" type="number" required step="0.000001" min={0.000001} max={1e12}
          defaultValue={l.quantity} onChange={e=>update(l,{quantity:Number(e.target.value)})}/></label>
        <label>{tr("unitPriceVnd")}<input data-testid="variation-rate" type="number" required step="any" min={0} max={1e12}
          defaultValue={l.rate} onChange={e=>update(l,{rate:Number(e.target.value)})}/></label>
      </div>
      <div className="row wrap"><strong className="spacer">{t("direct")} · {money(l.quantity*l.rate)}</strong>
        <button type="button" className="small" onClick={()=>set({...p,additions:p.additions.filter(r=>r.id!==l.id)})}>{tr("remove")}</button>
      </div>
    </div>)}
    {!changed?<p className="ce-tip">{t("first")}</p>:<Preview tools={tools} result={preview}/>}
  </Editor>;
}

function BudgetEditor({tools,close}:{tools:FieldTools;close:()=>void}){
  const {t}=useLabels();
  const v=tools.view;
  const [amount,set]=useState<number|null>(v.budget);
  const [note,explain]=useState("");
  const [clear,remove]=useState(false);
  const target=clear?null:amount;
  return <Editor title={v.budget===null?t("set"):t("revise")} close={close}
    disabled={!note.trim()||target===v.budget||(!clear&&(amount===null||!Number.isSafeInteger(amount)))}
    onSave={()=>tools.send({action:"budget",amount:target,note:note.trim()})}>
    <p>{t("revised")} · {money(v.revised)} đ</p>
    {!clear&&<label>{t("amount")}<input type="number" required min={0} max={Number.MAX_SAFE_INTEGER}
      step={1} data-testid="budget-amount" value={amount??""} onChange={e=>set(e.target.value===""?null:e.target.valueAsNumber)}/></label>}
    {v.budget!==null&&<label className="ce-check"><input type="checkbox" data-testid="budget-clear"
      checked={clear} onChange={e=>remove(e.target.checked)}/>{t("clear")}</label>}
    <label>{t("budgetNote")}<textarea data-testid="budget-note" rows={3} required value={note} maxLength={1000} onChange={e=>explain(e.target.value)}/></label>
    <Margin limit={target} committed={v.revised}/>
  </Editor>;
}

function Budget({tools}:{tools:FieldTools}){
  const {t}=useLabels();
  const v=tools.view;
  const [edit,open]=useState(false);
  const [page,go]=useState(0);
  const [query,find]=useState("");
  const [only,toggle]=useState(false);
  const scope=useMemo(()=>scopeNames(v),[v]);
  const list=useMemo(()=>{
    const key=norm(query);
    return budgetItems(v.lines).filter(l=>(!only||l.delta!==0)&&norm([scope.get(l.group),l.name,l.code].join(" ")).includes(key));
  },[v.lines,query,scope,only]);
  return <>
    <section className="card ce-panel fv">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("budget")}</h2>
        {v.admin?<button className="primary" type="button" data-testid="budget-edit" onClick={()=>open(true)}>{v.budget===null?t("set"):t("revise")}</button>:
          <span className="muted">{t("budgetAdmin")}</span>}
      </div>
      <div className="fv-summary">
        <div><span>{t("amount")}</span><strong data-testid="budget-value">{v.budget===null?"—":money(v.budget)}</strong></div>
        <div><span>{t("revised")}</span><strong>{money(v.revised)} đ</strong></div>
        <Margin limit={v.budget} committed={v.revised}/>
      </div>
      <p className="muted">{t("budgetHint")}</p>
      {!!v.budgets.length&&<details>
        <summary data-testid="budget-history">{t("history")} · {v.budgets.length}</summary>
        <Grid label={t("history")} headers={[t("time"),t("issued"),t("amount"),t("budgetNote")]}>
          {[...v.budgets].reverse().map((b,i)=><tr key={v.budgets.length-i}><td>{formatDate(b.at)}</td><td>{b.by}</td>
            <td className="ce-number">{b.amount===null?t("cleared"):money(b.amount)}</td>
            <td className="ce-text fv-text">{b.note}</td></tr>)}
        </Grid>
      </details>}
    </section>
    <section className="card ce-panel fv">
      <div className="row wrap ce-tools">
        <h2 className="spacer">{t("compare")} · {list.length}</h2>
        <input type="search" aria-label={tr("searchWork")} placeholder={tr("searchWork")} value={query} onChange={e=>{find(e.target.value);go(0);}}/>
        <label className="ce-check"><input type="checkbox" checked={only} onChange={e=>{toggle(e.target.checked);go(0);}}/>{t("changeOnly")}</label>
      </div>
      {!list.length?<p className="muted">{tr("noMatches")}</p>:<>
        <Grid label={t("compare")} headers={[tr("workName"),tr("unitShort"),t("existing"),t("difference"),t("current"),t("accepted"),t("remaining"),tr("unitPrice"),t("currentDirect")]}>
          {list.slice(page*30,page*30+30).map(l=><tr key={l.id}>
            <td className="ce-text">{l.code} · {l.name}<small className="muted">{scope.get(l.group)}</small></td><td>{l.unit}</td>
            <td className="ce-number">{number(l.original)}</td><td className="ce-number">{signed(l.delta)}</td>
            <td className="ce-number"><strong>{number(l.quantity)}</strong></td><td className="ce-number">{number(l.accepted)}</td>
            <td className="ce-number">{number(l.remaining)}</td><td className="ce-number">{number(l.rate)}</td>
            <td className="ce-number">{money(l.direct)}</td>
          </tr>)}
        </Grid>
        <Pager page={page} set={go} total={list.length}/>
      </>}
      <p className="muted small">{t("basis")}</p>
    </section>
    {edit&&<BudgetEditor tools={tools} close={()=>open(false)}/>}
  </>;
}
