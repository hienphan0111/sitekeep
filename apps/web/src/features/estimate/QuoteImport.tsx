import {tr,costLabel} from "./labels";
import {useState} from "react";
import type {CostKind,EstimateGroup,EstimateWork,InputPrice} from "@sitekeep/shared";
import {post} from "../../shared/api/client";
import {documentsApi} from "../documents/api";
import {kinds,typeNames,uuid,money,value} from "./calculate";
import {Category,Editor,Grid,Modal,Num,Pager,source,type Quote,type Tools} from "./Controls";
import {readQuotation,type QuoteMapping} from "./import-quote";
import {attachShifts} from "./machine-import";
import {readEstimate} from "./template";

type Bundle={groups:EstimateGroup[];works:EstimateWork[]};
type Candidate={quote:Quote;prices:InputPrice[];warnings:string[];bundle:Bundle|null};
export function QuoteImport({tools,previous}:{tools:Tools;previous?:Quote}){
  const {id,archive,close,book}=tools;
  const [file,setFile]=useState<File>();
  const [stored,setStored]=useState(previous);
  const [preview,setPreview]=useState<Candidate>();
  const [busy,wait]=useState(false),[error,fail]=useState("");
  const [manual,map]=useState(false);
  async function read(form:HTMLFormElement){
    if(busy)return;
    wait(true);fail("");
    try{
      let f=file,q=stored;
      if(!f && q){
        const r=await fetch(documentsApi.downloadUrl(id,q.versionId),{credentials:"same-origin"});
        if(!r.ok)throw new Error(tr("readFailed"));
        f=new File([await r.blob()],q.fileName);setFile(f);
      }
      if(!f || !f.size || f.size>25*1024*1024 || !/\.(xls[x]?|pdf)$/i.test(f.name))throw new Error(tr("fileTypes"));
      const spec=new FormData(form);
      const val=(k:string)=>String(spec.get(k) ?? "").trim();
      const mapping:QuoteMapping|undefined=manual ? {sheet:val("sheet"),firstRow:Number(val("firstRow")),
        lastRow:Number(val("lastRow"))||undefined,kind:val("kind") as CostKind,
        name:val("name"),unit:val("unit"),price:val("price"),code:val("code")||undefined,note:val("note")||undefined} : undefined;
      if(!q){
        const data=new FormData();data.append("file",f);
        q=await post<Quote>("/projects/"+id+"/estimates/quotes",data);
        archive(q);setStored(q);
      }
      const {rows,warnings}=await readQuotation(f,mapping,pages=>post("/projects/"+id+"/estimates/quotes/"+q.versionId+"/ocr",{pages}));
      const prices:InputPrice[]=rows.map(row=>({...row,id:uuid(),versionId:q.versionId,freight:row.freight ?? 0,supplier:row.supplier ?? "",date:row.date ?? "",source:"quote" as const}));
      // The source row is a page index for PDFs. Several items can share the same page.
      const position=(p:InputPrice)=>JSON.stringify([p.sheet,p.row,...(p.sheet==="PDF"?[p.code,p.name,p.unit]:[])]);
      const existing=new Set(book.prices.filter(p=>p.versionId===q.versionId).map(position));
      const fresh=prices.filter(p=>!existing.has(position(p)));
      if(fresh.length!==prices.length)warnings.unshift(tr("skipped")+" "+(prices.length-fresh.length)+" "+tr("alreadyImported"));
      let bundle:Bundle|null=null;
      if(!manual)await attachShifts(f,fresh);
      if(!manual && !existing.size && fresh.some(p=>p.sheet==="Giá tháng")){
        try{bundle=await readEstimate(f,fresh,q.versionId);}
        catch(e){warnings.unshift(tr("pricesOnly")+" "+(e as Error).message);}
      }
      if(!fresh.length)throw new Error([tr("noNewRows"),...warnings].join(" "));
      setPreview({quote:q,prices:fresh,bundle,warnings});
    }catch(e){fail((e as Error).message);}finally{wait(false);}
  }
  if(preview)return <Preview data={preview} tools={tools} back={()=>setPreview(undefined)}/>;
  const excel=/\.xlsx?$/i.test(file?.name ?? stored?.fileName ?? "");
  return <Modal title={tr("importQuotes")} close={close} locked={busy}>
    <form onSubmit={e=>{e.preventDefault();void read(e.currentTarget);}}>
      <div className="ce-body">
        <p>{tr("storedIn")} <b>{tr("quoteFolder")}</b>{tr("reviewBeforeSave")}</p>
        {!previous && <label className="ce-drop">{tr("chooseFile")}
          <input type="file" name="quote" required={!stored} accept=".pdf,.xlsx,.xls" disabled={busy}
            onChange={e=>{setFile(e.target.files?.[0]);setStored(undefined);fail("");map(false);}}/>
          <span className="muted">{tr("fileHint")}</span></label>}
        {stored && <div className="ce-tip">{tr("saved")} {source(id,stored)}</div>}
        {excel && <label className="ce-check"><input type="checkbox" checked={manual} onChange={e=>map(e.target.checked)}/><span>{tr("manualColumns")}</span></label>}
        {manual && <div className="ce-grid">
          <label>{tr("worksheet")}<input name="sheet" required placeholder={tr("monthlySheet")}/></label>
          <label>{tr("firstRow")}<input name="firstRow" required type="number" min={1} max={30000} defaultValue={2}/></label>
          <label>{tr("lastRow")}<input name="lastRow" type="number" min={1} max={30000}/></label>
          <label>{tr("category")}<select name="kind">{kinds.map(k=><option key={k} value={k}>{typeNames[k]}</option>)}</select></label>
          {[["code",tr("code"),"B"],["name",tr("name"),"C"],["unit",tr("unit"),"D"],["price",tr("unitPrice"),"F"],["note",tr("note"),"K"]].map(([k,n,s])=>
            <label key={k}>{tr("column")} {n}<input name={k} pattern="[A-Za-z]{1,3}" placeholder={s} required={k!=="note"&&k!=="code"}/></label>)}
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="row wrap"><span className="spacer"/><button type="button" onClick={close} disabled={busy}>{tr("close")}</button>
        <button data-testid="read-quote" className="primary" type="submit" disabled={busy}>{busy?tr("reading"):stored?tr("reread"):tr("saveAndRead")}</button>
      </footer>
    </form>
  </Modal>;
}

function Preview({data,tools,back}:{data:Candidate;tools:Tools;back:()=>void}){
  const {id,save,close,book}=tools;
  const [rows,setRows]=useState(data.prices);
  const [supplier,supply]=useState(""),[date,setDate]=useState("");
  const [origin,setOrigin]=useState<"quote"|"norm">("quote");
  const [bundle,loadBundle]=useState(false);
  const [chosen,choose]=useState(new Set(rows.map(p=>p.id)));
  const [page,setPage]=useState(0);
  const [search,find]=useState("");
  const [filter,select]=useState("");
  const list=rows.filter(p=>(!filter||p.kind===filter) && (p.code+" "+p.name).toLowerCase().includes(search.trim().toLowerCase()));
  const selected=bundle?rows:rows.filter(p=>chosen.has(p.id));
  const change=(p:InputPrice,d:Partial<InputPrice>)=>setRows(rows.map(x=>x===p?{...x,...d,machine:("kind" in d||"price" in d||"unit" in d)?undefined:x.machine}:x));
  const {warnings,quote,bundle:plan}=data;
  const untouched=rows===data.prices;
  async function accept(){
    const prices=selected.map(p=>({...p,source:origin,supplier:supplier || p.supplier,date:date || p.date}));
    if(!prices.length || prices.some(p=>!p.name.trim()||!p.unit.trim()))throw new Error(tr("checkFields"));
    if(book.prices.length+prices.length>10000)throw new Error(tr("tooManyPrices"));
    await save({prices:[...book.prices,...prices],...(bundle&&plan?{
      groups:[...book.groups,...plan.groups],works:[...book.works,...plan.works]}:{})});
  }
  return <Editor title={tr("reviewInputs")} close={close} onSave={accept} wide disabled={!selected.length}
    action={tr("saveRows")+" "+selected.length+" "+tr("priceRows")+(bundle?" "+tr("andEstimate"):"")}>
    <div className="row wrap"><b>{source(id,quote)}</b><span className="muted">{tr("currencyHint")}</span></div>
    {selected.some(p=>p.machine)&&<div className="ce-tip">{selected.filter(p=>p.machine).length} {costLabel("shiftLinked")}</div>}
    {plan && <div className="ce-tip">
      <label className="ce-check"><input type="checkbox" data-testid="with-estimate" checked={bundle} disabled={!untouched}
        onChange={e=>loadBundle(e.target.checked)}/>
        <b>{tr("includeEstimate")} {plan.groups.length} {tr("sectionSeparator")} {plan.works.length} {tr("workCount")}</b></label>
      {untouched ? tr("verifiedEstimate") :
        tr("editedPrices")}
      {bundle && plan.groups.map(g=><div key={g.id}>{g.name} · {money(g.reference)} đ</div>)}
    </div>}
    <div className="ce-grid">
      <label>{tr("source")}<select name="origin" value={origin} onChange={e=>setOrigin(e.target.value as typeof origin)}><option value="quote">{tr("quotes")}</option><option value="norm">{tr("norm")}</option></select></label>
      <label>{tr("priceBasis")}<input name="supplier" value={supplier} onChange={e=>supply(e.target.value)} maxLength={250}/></label>
      <label>{tr("effectiveDate")}<input name="effective" type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    </div>
    {warnings.length>0 && <details className="ce-warning"><summary>{warnings[0]}</summary>{warnings.slice(1).map((w,i)=><p key={i}>{w}</p>)}</details>}
    <div className="row wrap ce-tools">
      <input type="search" placeholder={tr("filterNameCode")} aria-label={tr("filterImported")} value={search} onChange={e=>{find(e.target.value);setPage(0);}}/>
      <select aria-label={tr("filterCategory")} value={filter} onChange={e=>{select(e.target.value);setPage(0);}}>
        <option value="">{tr("anyCategory")}</option>{kinds.map(k=><option key={k} value={k}>{typeNames[k]}</option>)}
      </select>
      <button type="button" disabled={bundle} onClick={()=>choose(new Set([...chosen,...list.map(p=>p.id)]))}>{tr("selectResults")}</button>
      <button type="button" disabled={bundle} onClick={()=>choose(new Set())}>{tr("clearSelection")}</button>
      <select disabled={bundle} value="" aria-label={tr("assignCategory")} onChange={e=>{
        const kind=e.target.value as CostKind;
        if(kind)setRows(rows.map(p=>chosen.has(p.id)?{...p,kind,machine:kind===p.kind?p.machine:undefined}:p));
      }}><option value="">{tr("assignSelected")}</option>{kinds.map(k=><option key={k} value={k}>{typeNames[k]}</option>)}</select>
      <b>{selected.length}/{rows.length}</b>
    </div>
    <Grid label={tr("quoteRows")} headers={[tr("select"),tr("position"),tr("category"),tr("code"),tr("name"),tr("unitShort"),tr("unitPriceVnd")]}>
      {list.slice(page*30,page*30+30).map(p=><tr key={p.id}><td><input type="checkbox" aria-label={tr("row")+" "+p.row} checked={bundle||chosen.has(p.id)} disabled={bundle}
        onChange={e=>{const next=new Set(chosen);if(e.target.checked)next.add(p.id);else next.delete(p.id);choose(next);}}/></td>
        <td>{p.sheet} · {p.row}</td>
        <td>{bundle?typeNames[p.kind]:<Category value={p.kind} set={kind=>change(p,{kind})}/>}</td>
        <td><input disabled={bundle} aria-label={tr("code")} value={p.code} onChange={e=>change(p,{code:e.target.value})}/></td>
        <td className="ce-text">{bundle?p.name:<textarea aria-label={tr("name")} rows={2} value={p.name} onChange={e=>change(p,{name:e.target.value})}/>}
          {p.freight>0 && <small className="muted">{tr("freightVnd")} · {value(p.freight)}</small>}
          {p.note && <small className="muted">{p.note}</small>}</td>
        <td><input disabled={bundle} aria-label={tr("unit")} value={p.unit} onChange={e=>change(p,{unit:e.target.value})}/></td>
        <td>{bundle?value(p.price):<Num label={tr("unitPrice")} value={p.price} optional set={price=>change(p,{price})}/>}</td>
      </tr>)}
    </Grid>
    <div className="row wrap"><button type="button" onClick={back}>{tr("rereadFile")}</button><span className="spacer"/>
      {selected.some(p=>p.price===null)&&<span className="ce-warn">{tr("unknownPrices")}</span>}
      <Pager page={page} set={setPage} total={list.length}/></div>
  </Editor>;
}
