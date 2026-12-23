import {Link,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {useState} from "react";
import {ledgerTotals,type CostRecord,type CostSummary,type CostStage,type CostContent} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {ApiError,get,post,put} from "../../shared/api/client";
import {formatDate,formatDay} from "../../shared/lib/format";
import {Report} from "../nni/ReportActions";
import {Editor,Grid,Num,Pager,type Tools} from "./Controls";
import {money,value} from "./calculate";
import {tr,costLabel as t} from "./labels";
import "./ledger.css";

const stages:CostStage[]=["estimate","tender","contract","settlement"];
const next=(r:CostRecord)=>stages[stages.indexOf(r.stage)+1];
const state=(r:CostRecord|CostSummary)=>r.finalizedAt?t("final"):t("draft");
const title=(r:CostRecord|CostSummary)=>"#"+r.number+" · "+t(r.stage)+" · "+r.title;
const columns=()=>[tr("section"),tr("code"),tr("workName"),tr("unitShort"),tr("quantity"),tr("unitPrice"),tr("amount")];
type Panel={mode:"new";from?:CostRecord}|{mode:"edit"|"lock";record:CostRecord};
const dateString=()=>{
  const d=new Date();
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};

export function CostLedger({tools:{id,book,report}}:{tools:Tools}){
  const url="/projects/"+id+"/estimates/ledger";
  const {data,error,reload}=useLoad(()=>get<CostSummary[]>(url),[url]);
  const [params]=useSearchParams();
  const [active,select]=useState<string|undefined>(params.get("record")??undefined);
  const [panel,show]=useState<Panel>();
  const [page,go]=useState(0);
  const [version,refresh]=useState(0);
  if(error)return <p className="ce-warning" role="alert">{error} <button onClick={reload}>{tr("refresh")}</button></p>;
  if(!data)return <p>{tr("loading")}</p>;
  const selected=data.find(r=>r.id===active)?.id??data[0]?.id;
  return <section className="card ce-panel">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("ledger")} · {data.length}</h2>
      <span className="muted">{t("baseRevision")} #{book.revision} · {money(report.total)} đ</span>
      <button className="primary" disabled={report.total===null} data-testid="ledger-new" onClick={()=>show({mode:"new"})}>{t("newRecord")}</button>
    </div>
    <div className="ce-route">{stages.map((stage,i)=><span key={stage}>{i+1} · {t(stage)}</span>)}</div>
    <p className="muted">{t("workflow")} {!book.admin&&t("admin")}</p>
    {report.total===null&&<div className="ce-warning">{t("complete")}</div>}
    {!data.length?<div className="ce-tip">{t("empty")}</div>:
      <div className="ce-ledger">
        <div className="ce-records">
          {data.slice(page*10,page*10+10).map(r=>
            <button key={r.id} className="ce-record" data-testid="ledger-record" aria-pressed={selected===r.id}
              onClick={()=>select(r.id)}>
              <span>#{r.number} · {t(r.stage)} · {state(r)}</span>
              <strong>{r.title}</strong>
              <small>{[formatDay(r.date),r.party].filter(Boolean).join(" · ")}</small>
              <b>{money(r.total)} đ</b>
            </button>)}
          <Pager total={data.length} page={page} set={go} size={10}/>
        </div>
        {selected&&<Details id={id} key={selected+"-"+version} url={url+"/"+selected} entries={data} admin={book.admin} show={show}/>}
      </div>}
    {panel&&<RecordEditor revision={book.revision} url={url} panel={panel} close={()=>show(undefined)}
      saved={r=>{select(r.id);refresh(v=>v+1);if(panel.mode==="new")go(0);reload();}}/>}
  </section>;
}

function Details({id,url,entries,admin,show}:{id:string;url:string;entries:CostSummary[];admin:boolean;show:(p:Panel)=>void}){
  const {t:ft}=useTranslation("coordination",{keyPrefix:"execution"});
  const {data:r,error,reload}=useLoad(()=>get<CostRecord>(url),[url]);
  if(error)return <p role="alert">{error} <button onClick={reload}>{tr("retry")}</button></p>;
  if(!r)return <p>{tr("loading")}</p>;
  const c=r.content,totals=ledgerTotals(c),parent=entries.find(p=>p.id===r.parentId);
  const groups=new Map(c.scopes.map(g=>[g.id,g.name]));
  if(!totals)return <div className="ce-warning">{t("invalid")}</div>;
  const caption=[state(r),t("record")+" · R"+r.revision,formatDay(c.date),c.party,t("baseRevision")+" #"+r.bookRevision,
    parent&&t("parent")+" #"+parent.number,c.executionRevision&&ft("source")+" "+c.executionRevision,r.finalizedBy,r.finalizedAt&&formatDate(r.finalizedAt)].filter(Boolean).join(" · ");
  return <div className="ce-detail" data-testid="ledger-detail">
    <h3>{title(r)}</h3>
    <p className="muted">{caption}</p>
    <div className="ce-stats">
      <div><span>{t("subtotal")}</span><strong>{money(totals.subtotal)}</strong></div>
      <div><span>{t("adjustment")}</span><strong>{money(c.adjustment)}</strong></div>
      {parent&&<div><span>{t("delta")}</span><strong>{money(r.total-parent.total)}</strong></div>}
      <div><span>{t("total")}</span><strong data-testid="ledger-total">{money(r.total)}</strong></div>
    </div>
    <div className="row wrap ce-tools">
      {!r.finalizedAt&&<button data-testid="ledger-edit" onClick={()=>show({mode:"edit",record:r})}>{t("edit")}</button>}
      {!r.finalizedAt&&admin&&<button className="primary" data-testid="ledger-lock" onClick={()=>show({mode:"lock",record:r})}>{t("finish")}</button>}
      {r.stage==="contract"&&r.finalizedAt&&<Link data-testid="ledger-field" className="btn small"
        to={"/projects/"+id+"/bim5d/field?contract="+r.id}>{ft("open")}</Link>}
      {r.finalizedAt&&next(r)&&<button className="primary" data-testid="ledger-next" onClick={()=>show({mode:"new",from:r})}>{t("newStage")} · {t(next(r)!)}</button>}
      <Report wide compact title={title(r)} info={caption+" · "+money(r.total)+" đ · "+c.note} headers={columns()}
        rows={c.lines.map(l=>[groups.get(l.group)??"",l.code,l.name,l.unit,l.quantity,l.rate,l.quantity*l.rate])}
        sections={()=>[{title:t("details"),headers:[tr("section"),tr("directCost"),tr("overhead"),tr("unmeasuredWork"),tr("profit"),tr("vat"),tr("temporaryFacilities"),tr("grandTotal")],
          rows:[...totals.groups.map(g=>[g.scope.name,g.direct,g.overhead,g.other,g.profit,g.vat,g.temporary,g.total]),
            [t("subtotal"),"","","","","","",totals.subtotal],[t("adjustment"),"","","","","","",c.adjustment],
            [t("total"),"","","","","","",r.total]]}]}/>
    </div>
    {c.note&&<p className="ce-tip">{c.note}</p>}
    <LineTable content={c}/>
    <details><summary>{t("details")}</summary>
      <Grid label={t("details")} headers={[tr("section"),tr("directCost"),tr("overhead"),tr("unmeasuredWork"),tr("profit"),tr("vat"),tr("temporaryFacilities"),tr("grandTotal")]}>
        {totals.groups.map(g=><tr key={g.scope.id}><td>{g.scope.name}</td>
          {[g.direct,g.overhead,g.other,g.profit,g.vat,g.temporary,g.total].map((n,i)=><td key={i} className="ce-number">{money(n)}</td>)}</tr>)}
      </Grid>
    </details>
    <p className="small muted">{t("updatedBy")} · {r.updatedBy} · {formatDate(r.updatedAt)}</p>
  </div>;
}

function LineTable({content,set}:{content:CostContent;set?:(d:CostContent)=>void}){
  const [page,go]=useState(0);
  const groups=new Map(content.scopes.map(g=>[g.id,g.name]));
  return <>
    <Grid label={tr("workItems")} headers={columns()}>
      {content.lines.slice(page*30,page*30+30).map(l=><tr key={l.id}>
        <td>{groups.get(l.group)}</td><td>{l.code}</td><td className="ce-text">{l.name}</td><td>{l.unit}</td>
        {(["quantity","rate"] as const).map(key=><td className="ce-number" key={key}>
          {set?<Num label={l.code+" · "+tr(key==="quantity"?"quantity":"unitPrice")} value={l[key]} max={key==="rate"?Number.MAX_SAFE_INTEGER:1e12}
            set={n=>set({...content,lines:content.lines.map(x=>x===l?{...x,[key]:n??0}:x)})}/>:value(l[key])}
        </td>)}
        <td className="ce-number">{money(l.quantity*l.rate)}</td>
      </tr>)}
    </Grid>
    <Pager total={content.lines.length} page={page} set={go}/>
  </>;
}

function RecordEditor({url,panel,revision,close,saved}:{url:string;panel:Panel;revision:number;close:()=>void;saved:(r:CostRecord)=>void}){
  const {t:ft}=useTranslation("coordination",{keyPrefix:"execution"});
  const creating=panel.mode==="new";
  const source=creating?panel.from:panel.record;
  const stage=creating?(source?next(source)!:"estimate"):panel.record.stage;
  const [name,rename]=useState(source?.title??"");
  const [confirmed,check]=useState(false);
  const [c,set]=useState<CostContent>(()=>({
    lines:[],scopes:[],adjustment:0,note:"",party:"",...source?.content,date:creating?dateString():panel.record.content.date,
  }));
  const totals=creating?null:ledgerTotals(c);
  const editable=panel.mode==="edit"&&stage!=="estimate";
  const meta={title:name,party:c.party,date:c.date,note:c.note};
  async function submit(){
    try{
      if(panel.mode==="new"){
        saved(await post<CostRecord>(url,{...meta,...(panel.from?{parentId:panel.from.id}:{bookRevision:revision})}));
      }else{
        const target=url+"/"+panel.record.id;
        const revision=panel.record.revision;
        if(panel.mode==="lock"){
          if(confirmed)saved(await post<CostRecord>(target+"/finalize",{revision}));
        }else{
          if(!totals||(c.adjustment&&!c.note.trim()))throw new Error(t("invalid"));
          saved(await put<CostRecord>(target,{...meta,revision,adjustment:c.adjustment,lines:c.lines.map(({id,rate,quantity})=>({id,quantity,rate}))}));
        }
      }
    }catch(e){
      if(e instanceof ApiError&&(e.body as {details?:{issue?:string}})?.details?.issue==="siteHold")throw Error(ft("siteHold"));
      if(e instanceof ApiError&&e.status===409)throw new Error(t("outdated"));
      throw e;
    }
  }
  if(panel.mode==="lock")return <Editor title={t("finish")} action={t("finish")} close={close} onSave={submit} disabled={!confirmed}>
    <h3>{title(panel.record)} · {money(panel.record.total)} đ</h3>
    <label className="ce-check"><input type="checkbox" data-testid="ledger-confirm" checked={confirmed} onChange={e=>check(e.target.checked)}/>{t("lock")}</label>
  </Editor>;
  return <Editor wide={editable} title={t(stage)} onSave={submit} close={close}>
    <div className="ce-tip">{creating&&source?title(source)+" · "+money(source.total)+" đ":t("frozen")+" #"+(source?.bookRevision??revision)}</div>
    <label>{t("title")}<input data-testid="ledger-title" required maxLength={250} value={name} onChange={e=>rename(e.target.value)}/></label>
    <div className="ce-grid">
      <label>{t("party")}<input value={c.party} maxLength={250} onChange={e=>set({...c,party:e.target.value})}/></label>
      <label>{t("date")}<input type="date" required value={c.date} onChange={e=>set({...c,date:e.target.value})}/></label>
      {editable&&<label>{t("adjustment")}<input type="number" required step={1} data-testid="ledger-adjustment"
        defaultValue={c.adjustment} onChange={e=>set({...c,adjustment:Number(e.target.value)})}/></label>}
    </div>
    <label>{t("note")}<textarea data-testid="ledger-note" required={!!c.adjustment} maxLength={2000} rows={2} value={c.note} onChange={e=>set({...c,note:e.target.value})}/></label>
    {editable&&<>
      <LineTable content={c} set={set}/>
      <div className="ce-tip" role="status">{t("total")} · <b>{totals?money(totals.total):t("invalid")}</b></div>
    </>}
  </Editor>;
}
