import {roundDong} from "@sitekeep/shared";
import {useTranslation} from "react-i18next";
import {NormLibrary} from "./NormLibrary";
import {SupplierPanel} from "./SupplierPanel";
import {FormulaExport} from "./FormulaExport";
import {SupplyPage} from "./SupplyPage";
import {FinancePortfolio} from "./FinancePortfolio";
import {FieldPage} from "./FieldPage";
import {CostLedger} from "./CostLedger";
import {tr,costLabel} from "./labels";
import {useMemo,useState} from "react";
import {Link,NavLink,useParams} from "react-router-dom";
import type {CostKind,EstimateBook,EstimateGroup,EstimateWork,InputPrice} from "@sitekeep/shared";
import {useLoad,useProject} from "../../app/context/project";
import {ApiError,get,put} from "../../shared/api/client";
import {BoqPage} from "../coordination/components/BoqPage";
import {Report} from "../nni/ReportActions";
import {calculateEstimate,kinds,typeNames,money,norm,value,type Calculated} from "./calculate";
import {Grid,Pager,Source,source,type Quote,type Tools} from "./Controls";
import {AccessEditor,GroupEditor,PriceEditor,WorkEditor} from "./Editors";
import {QuoteImport} from "./QuoteImport";
import "./estimate.css";


type Panel={tab:"upload";q?:Quote}|{tab:"price";price?:InputPrice;kind?:CostKind}|{tab:"work";work?:EstimateWork;group?:string}|{tab:"group";group?:EstimateGroup}|{tab:"editors"};

export function EstimatePage(){
  const {t}=useTranslation("coordination",{keyPrefix:"execution"});
  const {t:supply}=useTranslation("coordination",{keyPrefix:"supply"});
  const tabs={prices:tr("inputs"),quotes:tr("quotes"),suppliers:costLabel("vendors"),norms:costLabel("norms"),rates:tr("unitRates"),resources:tr("resources"),budget:tr("sectionEstimates"),ledger:costLabel("ledger"),field:t("field"),supply:supply("tab"),portfolio:t("portfolio"),boq:tr("ifcQuantities")};
  const {id}=useProject();
  const {section="prices"}=useParams();
  const root="/projects/"+id+"/bim5d";
  return <div className="page ce ce-page" style={{maxWidth:"none"}}>
    <div className="row wrap ce-heading"><h1 className="spacer">{tr("pageTitle")}</h1>
      <Link className="btn small" to={"/projects/"+id+"/bim4d"}>BIM 4D →</Link>
    </div>
    <nav className="ce-tabs" aria-label={tr("estimate")}>
      {Object.entries(tabs).map(([k,label])=><NavLink key={k} end to={k==="prices"?root:root+"/"+k}>{label}</NavLink>)}
    </nav>
    {section==="supply"?<SupplyPage id={id} key={id}/>:section==="portfolio"?<FinancePortfolio id={id} key={id}/>:section==="field"?<FieldPage id={id} key={id}/>:section==="boq"?<BoqPage key={id}/>:<ProjectCosts section={section} key={id}/>}
  </div>;
}

function ProjectCosts({section}:{section:string}){
  const {id}=useProject();
  const path="/projects/"+id+"/estimates";
  const [panel,open]=useState<Panel>();
  const [notice,say]=useState("");
  const [refresh,bump]=useState(0);
  const {data,error,reload,setData}=useLoad(async()=>{
    try{
      const [book,quotes]=await Promise.all([get<EstimateBook>(path),get<Quote[]>(path+"/quotes")]);
      return {book,quotes};
    }catch(e){
      if(e instanceof ApiError && e.status===403)throw new Error(tr("accessRequired"));
      throw e;
    }
  },[path]);
  const report=useMemo(()=>data?calculateEstimate(data.book):null,[data?.book]);
  if(error)return <div className="card"><p role="alert">{error}</p><button onClick={reload}>{tr("retry")}</button></div>;
  if(!data||!report)return <p role="status">{tr("loading")}</p>;
  const {book,quotes}=data;
  const close=()=>open(undefined);
  const tools:Tools={id,book,report,quotes,close,archive:q=>setData(old=>old&&({...old,quotes:[q,...old.quotes.filter(r=>r.versionId!==q.versionId)]})),
    save:async updates=>{
      const {revision,prices,groups,works,editors}=book;
      const next={prices,groups,works,editors,norms:book.norms??[],...updates};
      try{
        const result=await put<{revision:number}>(path,{revision,...next});
        setData(old=>old&&({...old,book:{...book,...next,revision:result.revision}}));
        say(tr("savedRevision")+" "+result.revision);
      }catch(e){
        if(e instanceof ApiError && e.status===409)throw new Error(tr("staleEstimate"));
        throw e;
      }
    }};
  const missing=book.prices.filter(p=>p.price===null).length;
  const upload=()=>open({tab:"upload"});
  return <>
    <div className="row wrap ce-tools">
      <span className="spacer muted small" role="status">{notice||tr("revision")+" "+book.revision}</span>
      <button className="small" onClick={()=>{say("");bump(n=>n+1);reload();}}>{tr("refresh")}</button>
      {book.admin&&<button className="small" data-testid="estimate-access" onClick={()=>open({tab:"editors"})}>{tr("permissions")}</button>}
      {section!=="ledger"&&!!book.prices.length&&<><EstimateReport tools={tools}/><FormulaExport tools={tools}/></>}
      {section!=="ledger"&&<button className="primary" onClick={upload} data-testid="estimate-upload">{tr("importFile")}</button>}
    </div>
    {section!=="ledger"&&<div className="ce-stats">
      <div><span>{tr("inputs")}</span><strong>{book.prices.length}</strong><small className={missing?"ce-warn":""}>{missing} {tr("missingRates")}</small></div>
      <div><span>{tr("quotes")}</span><strong>{new Set(quotes.map(q=>q.fileId)).size}</strong><small>{quotes.length} {tr("versions")}</small></div>
      <div><span>{tr("workItems")}</span><strong>{book.works.length}</strong><small>{book.groups.length} {tr("sectionCount")}</small></div>
      <div><span>{tr("estimatedTotal")}</span><strong data-testid="estimate-total">{money(report.total)}</strong><small>{report.total===null?tr("incomplete"):tr("includesTax")}</small></div>
    </div>}
    {section==="ledger"?<CostLedger tools={tools} key={book.revision+"-"+refresh}/>:
      section==="norms"?<NormLibrary tools={tools}/>:section==="suppliers"?<SupplierPanel tools={tools}/>:
      section==="quotes"?<Archive tools={tools} open={open}/>:section==="budget"?<Budget tools={tools} open={open}/>:
      section==="rates"?<Rates tools={tools} open={open}/>:<Prices key={section} tools={tools} open={open} resources={section==="resources"}/>}
    {panel?.tab==="upload"&&<QuoteImport tools={tools} previous={panel.q}/>}
    {panel?.tab==="editors"&&<AccessEditor tools={tools}/>}
    {panel?.tab==="price"&&<PriceEditor tools={tools} item={panel.price} kind={panel.kind}/>}
    {panel?.tab==="work"&&<WorkEditor tools={tools} item={panel.work} group={panel.work?.group??panel.group??""}/>}
    {panel?.tab==="group"&&<GroupEditor tools={tools} item={panel.group}/>}
  </>;
}
type Props={tools:Tools;open:(panel:Panel)=>void};
function Archive({tools:{quotes,id},open}:Props){
  return <section className="card ce-panel">
    <div className="row wrap"><h2 className="spacer">{tr("quoteFolder")}</h2>
      {quotes[0]&&<Link className="btn small" to={"/projects/"+id+"/files/"+quotes[0].folderId}>{tr("openFolder")}</Link>}</div>
    {!quotes.length?<p>{tr("noQuotes")}</p>:
    <Grid label={tr("originalFile")} headers={[tr("fileVersion"),tr("uploadedAt"),tr("actions")]}>
      {quotes.map(q=><tr key={q.versionId}><td className="ce-text">{source(id,q)}</td>
        <td>{new Date(q.uploadedAt).toLocaleString("vi-VN")}</td><td><button className="small" onClick={()=>open({tab:"upload",q})}>{tr("rereadFile")}</button></td></tr>)}
    </Grid>}
  </section>;
}
function Prices({tools:{book,report,id,quotes},open,resources}:Props&{resources:boolean}){
  const [query,set]=useState(""),[kind,select]=useState(""),[page,go]=useState(0);
  const list=book.prices.filter(p=>(!resources||report.consumption.has(p.id))&&(!kind||p.kind===kind)&&
    norm([p.code,p.name,p.supplier,p.note].join(" ")).includes(norm(query)));
  return <section className="card ce-panel">
    <div className="row wrap ce-tools"><h2 className="spacer">{resources?tr("resources"):tr("inputTable")} · {list.length}</h2>
      <input type="search" aria-label={tr("searchPrices")} placeholder={tr("searchSupplier")} value={query} onChange={e=>{set(e.target.value);go(0);}}/>
      <select aria-label={tr("filterCategory")} value={kind} onChange={e=>{select(e.target.value);go(0);}}>
        <option value="">{tr("allCategories")}</option>{kinds.map(k=><option key={k} value={k}>{typeNames[k]} · {book.prices.filter(p=>p.kind===k).length}</option>)}
      </select>
      {!resources&&<button onClick={()=>open({tab:"price",kind:kind?kind as CostKind:undefined})}>{tr("addRate")}</button>}
    </div>
    {!list.length?<p className="muted">{book.prices.length?tr("noMatches"):tr("inputHint")}</p>:
    <Grid label={tr("inputs")} headers={[tr("category"),tr("code"),tr("specification"),tr("unitShort"),...(resources?[tr("consumption")]:[]),tr("unitPrice"),tr("freight"),tr("sitePrice"),...(resources?[tr("amount")]:[]),tr("source"),""]}>
      {list.slice(page*30,page*30+30).map(p=>{
        const rate=p.price===null?null:p.price+p.freight,qty=report.consumption.get(p.id)??null;
        return <tr key={p.id}><td>{typeNames[p.kind]}{p.machine&&<small className="muted" title={costLabel("shift")}>{costLabel("formula")}</small>}</td><td>{p.code}</td><td className="ce-text">{p.name}</td><td>{p.unit}</td>
          {resources&&<td className="ce-number">{value(qty)}</td>}<td className="ce-number">{value(p.price)}</td><td className="ce-number">{value(p.freight)}</td>
          <td className="ce-number"><b>{value(rate)}</b></td>{resources&&<td className="ce-number">{money(qty===null||rate===null?null:qty*rate)}</td>}
          <td className="ce-text"><Source id={id} p={p} quotes={quotes}/></td>
          <td><button className="small" onClick={()=>open({tab:"price",price:p})}>{tr("details")}</button></td></tr>;
      })}
    </Grid>}
    <Pager page={page} set={go} total={list.length}/>
    <p className="small muted">{resources?tr("quantityHint"):tr("priceHint")}</p>
  </section>;
}
function Rates({tools:{book,report},open}:Props){
  const [group,set]=useState(""),[query,search]=useState(""),[page,go]=useState(0);
  const items=report.works.filter(r=>(!group||r.work.group===group)&&norm(r.work.code+" "+r.work.name).includes(norm(query)));
  return <section className="card ce-panel">
    <div className="row wrap ce-tools"><h2 className="spacer">{tr("workHeading")} {items.length}</h2>
      <input type="search" aria-label={tr("searchWork")} placeholder={tr("searchCode")} value={query} onChange={e=>{search(e.target.value);go(0);}}/>
      <select aria-label={tr("section")} value={group} onChange={e=>{set(e.target.value);go(0);}}><option value="">{tr("allSections")}</option>
        {book.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
      <button onClick={()=>open({tab:"group"})}>{tr("addSection")}</button>
      <button className="primary" disabled={!book.groups.length} onClick={()=>open({tab:"work",group})}>{tr("addWork")}</button>
    </div>
    {!items.length?<p>{tr("workHint")}</p>:
    <Grid label={tr("unitRates")} headers={[tr("code"),tr("workItems"),tr("unitShort"),tr("quantity"),...kinds.map(k=>typeNames[k]),tr("unitPrice"),tr("amount"),""]}>
      {items.slice(page*30,page*30+30).map(({work:w,rates,unitPrice,amount})=><tr key={w.id}>
        <td>{w.code}</td><td className="ce-text">{w.name}<div className="small muted">{book.groups.find(g=>g.id===w.group)?.name} {w.row?"· "+w.row:""}</div></td>
        <td>{w.unit}</td><td className="ce-number">{value(w.quantity)}</td>
        {kinds.map(k=><td className="ce-number" key={k}>{money(unitPrice===null?null:rates[k])}</td>)}
        <td className="ce-number">{value(unitPrice)}</td><td className="ce-number"><b>{money(amount)}</b></td>
        <td><button className="small" onClick={()=>open({tab:"work",work:w})}>{tr("consumption")}</button></td></tr>)}
    </Grid>}
    <Pager page={page} set={go} total={items.length}/>
    <p className="small muted">{tr("roundingHint")}</p>
  </section>;
}
function Budget({tools:{report,quotes,id},open}:Props){
  return <section className="card ce-panel">
    <div className="row wrap"><h2 className="spacer">{tr("sectionSummary")}</h2>
      <button onClick={()=>open({tab:"group"})}>{tr("addSection")}</button></div>
    {!report.groups.length&&<p>{tr("noSections")}</p>}
    {report.groups.map(r=>{
      const g=r.group,q=quotes.find(s=>s.versionId===g.versionId);
      return <details className="ce-tip" key={g.id} open={report.groups.length<=2}>
        <summary><b>{g.name} · {money(r.amount)} đ</b> · {r.rows.length} {tr("workCount")}</summary>
        <div className="row wrap"><span className="spacer">{q&&source(id,q)}</span>
          <button className="small" onClick={()=>open({tab:"group",group:g})}>{tr("editFactors")}</button></div>
        {r.amount===null?<p className="ce-warn">{tr("incompletePrefix")} {r.missing} {tr("unpricedWork")}</p>:
        <Grid label={tr("totalCost")} headers={[tr("costItem"),tr("percentage"),tr("valueVnd")]}>
          {breakdown(r).map(([name,factor,amount])=><tr key={name}><td>{name}</td><td>{factor}</td><td className="ce-number">{money(amount)}</td></tr>)}
        </Grid>}
      </details>;
    })}
  </section>;
}
function breakdown(r:Calculated["groups"][number]):[string,string,number|null][]{
  const g=r.group,pct=(p:number)=>value(p)+"%";
  return [[tr("directCost"),"",r.direct],...kinds.map((k):[string,string,number]=>[typeNames[k],"",r.costs[k]]),
    [tr("overhead"),pct(g.overhead),r.overhead],[tr("unmeasuredWork"),pct(g.other),r.other],
    [tr("profit"),pct(g.profit),r.profit],[tr("beforeTax"),"",r.preTax],[tr("vat"),pct(g.vat),r.vat],
    [tr("temporaryAfterTax"),pct(g.temporary),r.temporary],[tr("grandTotal"),"",r.amount],
    ...(g.reference===null?[]:[[tr("importedTotal"),"",g.reference],[tr("variance"),"",roundDong(r.amount!)-g.reference]] as [string,string,number][])];
}

function EstimateReport({tools:{report,quotes,book}}:{tools:Tools}){
  const name=(v:string|null)=>{const q=quotes.find(r=>r.versionId===v);return q?q.fileName+" · V"+q.version:"";};
  return <Report wide compact title={tr("estimate")} info={"BIM 5D · VND · #"+book.revision+" "+tr("totalSuffix")+" "+money(report.total)}
    headers={[tr("section"),tr("costItem"),tr("percentage"),tr("valueVnd"),tr("source")]}
    rows={report.groups.flatMap(r=>r.amount===null?[[r.group.name,tr("missingData"),"","—",name(r.group.versionId)]]:
      breakdown(r).map(([k,p,v])=>[r.group.name,k,p,v??"—",name(r.group.versionId)]))}
    sections={()=>[
      {title:tr("inputs"),headers:[tr("category"),tr("code"),tr("name"),tr("unitShort"),tr("price"),tr("freight"),tr("consumption"),tr("supplier"),tr("date"),tr("file"),"Trang",tr("row"),tr("source")],
        rows:book.prices.map(p=>[typeNames[p.kind],p.code,p.name,p.unit,p.price??"—",p.freight,report.consumption.get(p.id)??"—",p.supplier,p.date,name(p.versionId),p.sheet,p.row||"",p.note])},
      {title:tr("rateSummary"),headers:[tr("section"),tr("code"),tr("workItems"),tr("unitShort"),tr("quantity"),...kinds.map(k=>typeNames[k]),tr("unitPrice"),tr("amount")],
        rows:report.works.map(({work:w,rates,unitPrice,amount})=>[book.groups.find(g=>g.id===w.group)?.name??"",w.code,w.name,w.unit,w.quantity??"—",
          ...kinds.map(k=>unitPrice===null?"—":rates[k]),unitPrice??"—",amount??"—"])},
      {title:tr("consumption"),headers:[tr("workItems"),tr("workName"),tr("code"),tr("component"),tr("unitShort"),tr("norm"),tr("factor"),tr("sitePrice"),tr("file"),tr("row")],
        rows:book.works.flatMap(w=>w.parts.map(r=>{const p=report.prices.get(r.input)!;return [w.code,w.name,p.code,p.name,p.unit,r.usage,r.factor,p.price===null?"—":p.price+p.freight,name(p.versionId),p.row||""];}))}
    ]}/>;
}
