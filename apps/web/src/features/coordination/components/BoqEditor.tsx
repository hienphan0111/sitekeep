import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { BoqConfig, BoqElement, BoqSettings, BoqUnit } from "@sitekeep/shared";
import { Dialog } from "../../../shared/ui/Dialog";
import { IfcRatePicker } from "../../estimate/IfcRatePicker";
import { editBook, importRows, nextId, saveBook, suggestRows, type Book, type BookError, type EditTab } from "../boq-editor";
import "./boq-editor.css";

type Props = {
  settings: BoqSettings;
  elements: BoqElement[];
  fileName: string;
  onClose(): void;
  onSave(config:BoqConfig): Promise<void>;
};

const tabs=["rates","rules","manual","access"] as const;
const pageSize=25;
const byName=(a:string,b:string)=>a.localeCompare(b,"vi",{numeric:true});

export function BoqEditor({settings,elements,fileName,onClose,onSave}:Props) {
  const {t}=useTranslation("coordination",{keyPrefix:"boqEdit"});
  const {t:library}=useTranslation("coordination",{keyPrefix:"estimatesNorm"});
  const {t:picker}=useTranslation("coordination",{keyPrefix:"ifcPicker"});
  const {t:c}=useTranslation("common");
  const [book,setBook]=useState(()=>editBook(settings));
  const [tab,setTab]=useState<EditTab>("rates");
  const [page,setPage]=useState(0);
  const [query,setQuery]=useState("");
  const [manualOnly,setManualOnly]=useState(false);
  const [pasting,setPasting]=useState(false);
  const [estimating,setEstimating]=useState(false);
  const [excel,setExcel]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const inventory=useMemo(()=>{
    const classes=new Set<string>(),types=new Set<string>(),materials=new Set<string>();
    const guids=new Set<string>();
    for (const e of elements) {
      guids.add(e.guid);
      if(e.issue==="duplicate") continue;
      classes.add(e.ifcClass);
      if(e.type) types.add(e.type);
      if(e.material) materials.add(e.material);
    }
    return {
      classes:[...classes].sort(byName),types:[...types].sort(byName),materials:[...materials].sort(byName),guids,
    };
  },[elements]);

  function reset() {setError("");setNotice("");}
  function change(patch:Partial<Book>) {reset();setBook({...book,...patch});}
  function move(key:EditTab,n=0) {reset();setTab(key);setPage(n);setQuery("");}
  function fail(problem:BookError,paste=false) {
    move(problem.tab,paste ? 0 : Math.floor(((problem.row ?? 1)-1)/pageSize));
    if(problem.tab==="manual") setManualOnly(false);
    setError((problem.row ? t("errorRow",{n:problem.row})+" · " : "")+t(problem.error));
  }
  async function save(e:FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (excel.trim()) {setPasting(true);fail({tab:"rates",error:"unapplied"});return;}
    const result=saveBook(book);
    if ("error" in result) {fail(result);return;}
    setBusy(true);
    reset();
    try {await onSave(result);}
    catch(e) {setError((e as Error).message);setBusy(false);}
  }
  function append(paste:boolean) {
    const old=saveBook(book);
    if ("error" in old) {fail(old);return;}
    const result=paste ? importRows(book,excel) : suggestRows(book,inventory.classes);
    if ("error" in result) {fail(result,paste);return;}
    move("rates",Math.floor(book.rates.length/pageSize));
    setBook(result.draft);
    if (paste) {setExcel("");setPasting(false);}
    setNotice(result.n ? t(paste ? "imported" : "suggested",{n:result.n}) : t("noSuggestion"));
  }

  const q=query.trim().toLowerCase();
  const match=(...terms:(string|null|undefined)[])=>!q || terms.some(v=>v?.toLowerCase().includes(q));
  const rateMap=new Map(book.rates.map(r=>[r.id,r]));
  const rates=book.rates.map((r,i)=>({r,i})).filter(({r})=>match(r.code,r.name,r.source));
  const rules=book.rules.map((r,i)=>({r,i})).filter(({r})=>match(r.ifcClass,r.type,r.material,rateMap.get(r.rateId)?.code));
  const assignments=useMemo(()=>{
    if (tab!=="manual") return [];
    const shown:{guid:string;item?:BoqElement}[]=elements.map(item=>({guid:item.guid,item}));
    for (const guid of book.overrides.keys()) if(!inventory.guids.has(guid)) shown.push({guid});
    return shown.filter(({guid,item})=>(!manualOnly || book.overrides.has(guid)) && match(guid,item?.name,item?.ifcClass,item?.storey));
  },[tab,elements,inventory,book.overrides,q,manualOnly]);
  const members=settings.members.filter(m=>match(m.name,m.company));
  const count={rates:rates.length,rules:rules.length,manual:assignments.length,access:members.length}[tab];
  const offset=Math.min(page*pageSize,Math.max(0,Math.floor((count-1)/pageSize)*pageSize));
  const end=offset+pageSize;
  const search={rates:"search",rules:"ruleSearch",manual:"manualSearch",access:"memberSearch"} as const;
  const filter=<input type="search" value={query} aria-label={t(search[tab])} placeholder={t(search[tab])}
    onChange={e=>{setQuery(e.target.value);setPage(0);}}/>;
  const codeSelect=(id:number|undefined,update:(id:number|undefined)=>void,manual=false)=>
    <select name={manual ? "manualCode" : "ruleCode"} aria-label={t("code")} value={id ?? ""} onChange={e=>update(e.target.value==="" ? undefined : Number(e.target.value))}>
      {manual && <option value="">{t("automatic")}</option>}
      {book.rates.map(r=><option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
    </select>;
  const units:Record<BoqUnit,string>={count:t("count"),length:"m",area:"m²",volume:"m³"};
  const remove=(action:()=>void)=><button type="button" className="small danger" onClick={action}>{c("actions.delete")}</button>;
  return createPortal(<Dialog wide title={t("title")} onClose={()=>{if(!busy)onClose();}}>
    <form className="boq-editor" onSubmit={save}>
      <div className="bqe-file"><span>{fileName}</span><span>{t("pending")}</span></div>
      <fieldset disabled={busy}>
        <div className="bqe-tabs">
          {tabs.map(key=><button key={key} type="button" data-boq-tab={key} aria-pressed={tab===key} onClick={()=>move(key)}>
            {t(key)}{key!=="access" && <span>{key==="rates" ? book.rates.length : key==="rules" ? book.rules.length : book.overrides.size}</span>}
          </button>)}
        </div>
        {tab==="rates" && <>
          <p className="muted">{t("ratesHint")}</p>
          <div className="bqe-tools">
            {filter}
            <button type="button" data-testid="boq-estimate" aria-expanded={estimating}
              onClick={()=>{reset();setEstimating(!estimating);}}>{picker("title")}</button>
            <button type="button" data-testid="boq-paste" aria-expanded={pasting} onClick={()=>setPasting(!pasting)}>{t("paste")}</button>
            <button type="button" data-testid="boq-suggest" disabled={!inventory.classes.length} onClick={()=>append(false)}>{t("suggest")}</button>
            <button type="button" data-testid="boq-add" disabled={book.rates.length>=1000} onClick={()=>{
              move("rates",Math.floor(book.rates.length/pageSize));
              change({rates:[...book.rates,{id:nextId(book),code:"",name:"",unit:"count",price:"",source:""}]});
            }}>+ {t("addRate")}</button>
          </div>
          {estimating && <IfcRatePicker book={book} elements={elements} onApply={({draft,rate,index,previous,guid})=>{
            move("rates",Math.floor(index/pageSize));
            setBook(draft);
            setEstimating(false);
            setNotice(guid ? library("applied",{code:rate.code,guid}) : rate.code+" · "+picker(previous ? "updated" : "added"));
          }}/>}
          {pasting && <div className="bqe-paste">
            <label>{t("pasteHint")}<b>{t("pasteFormat")}</b>
              <textarea name="excel" rows={3} value={excel} onChange={e=>{setExcel(e.target.value);reset();}}/>
            </label>
            <button type="button" data-testid="boq-import" disabled={!excel.trim()} onClick={()=>append(true)}>{t("append")}</button>
            <button className="ghost" type="button" onClick={()=>{setExcel("");setPasting(false);reset();}}>{c("actions.cancel")}</button>
          </div>}
          {!count && <p className="bqe-empty">{book.rates.length ? c("empty.noResults") : t("empty")}</p>}
          {rates.slice(offset,end).map(({r,i})=>{
            const patch=(value:Partial<typeof r>)=>change({rates:book.rates.map(v=>v===r ? {...r,...value} : v)});
            return <div key={r.id} className="boq-rate">
              <span>{i+1}</span>
              <label>{t("code")}<input name="code" value={r.code} maxLength={40} onChange={e=>patch({code:e.target.value})}/></label>
              <label>{t("name")}<input name="rateName" value={r.name} maxLength={160} onChange={e=>patch({name:e.target.value})}/></label>
              <label>{t("unit")}<select name="unit" value={r.unit} onChange={e=>patch({unit:e.target.value as BoqUnit})}>
                {Object.entries(units).map(([k,v])=><option key={k} value={k}>{v}</option>)}
              </select></label>
              <label>{t("price")}<input name="price" inputMode="numeric" value={r.price} placeholder={c("status.unknown")} onChange={e=>patch({price:e.target.value})}/></label>
              <label>{t("source")}<input name="source" value={r.source} maxLength={200} onChange={e=>patch({source:e.target.value})}/></label>
              {remove(()=>{
                if(book.rules.some(v=>v.rateId===r.id) || [...book.overrides.values()].includes(r.id)) {
                  setNotice("");setError(t("inUse"));return;
                }
                change({rates:book.rates.filter(v=>v!==r)});
              })}
            </div>;
          })}
        </>}
        {tab==="rules" && <>
          <p className="muted">{t("rulesHint")}</p>
          <div className="bqe-tools">
            {filter}
            <button type="button" disabled={!book.rates.length || book.rules.length>=2000} onClick={()=>{
              move("rules",Math.floor(book.rules.length/pageSize));
              change({rules:[...book.rules,{ifcClass:"",type:"",material:"",rateId:book.rates[0]!.id}]});
            }}>+ {t("addRule")}</button>
          </div>
          <datalist id="bqe-classes">{inventory.classes.map(s=><option key={s} value={s}/>)}</datalist>
          <datalist id="bqe-types">{inventory.types.map(s=><option key={s} value={s}/>)}</datalist>
          <datalist id="bqe-materials">{inventory.materials.map(s=><option key={s} value={s}/>)}</datalist>
          {!count && <p className="bqe-empty">{!book.rates.length ? t("needRate") : book.rules.length ? c("empty.noResults") : t("noRules")}</p>}
          {rules.slice(offset,end).map(({r,i})=>{
            const patch=(value:Partial<typeof r>)=>change({rules:book.rules.map(v=>v===r ? {...r,...value} : v)});
            return <div className="bqe-rule" key={i}>
              <span>{i+1}</span>
              <label>{t("ifcClass")}<input name="ifcClass" value={r.ifcClass} maxLength={100} list="bqe-classes" onChange={e=>patch({ifcClass:e.target.value})}/></label>
              <label>{t("type")}<input name="type" value={r.type} maxLength={160} list="bqe-types" placeholder={t("any")} onChange={e=>patch({type:e.target.value})}/></label>
              <label>{t("material")}<input name="material" value={r.material} maxLength={160} list="bqe-materials" placeholder={t("any")} onChange={e=>patch({material:e.target.value})}/></label>
              <label>{t("code")}{codeSelect(r.rateId,id=>patch({rateId:id!}))}</label>
              {remove(()=>change({rules:book.rules.filter(v=>v!==r)}))}
            </div>;
          })}
        </>}
        {tab==="manual" && <>
          <p className="muted">{t("manualHint")}</p>
          <div className="bqe-tools">
            {filter}
            <label className="bqe-check"><input type="checkbox" checked={manualOnly} onChange={e=>{setManualOnly(e.target.checked);setPage(0);}}/>{t("onlyManual")}</label>
          </div>
          {!book.rates.length && <p>{t("needRate")}</p>}
          {assignments.slice(offset,end).map(({guid,item})=><div className="bqe-assignment" key={guid}>
            <div>
              <b>{item ? [item.name,item.ifcClass,item.storey].filter(Boolean).join(" · ") : t("outside")}</b>
              <small>{guid}</small>
            </div>
            {item?.issue==="duplicate" && !book.overrides.has(guid) ? <span className="muted">{t("notUnique")}</span> :
              codeSelect(book.overrides.get(guid),id=>{
                const overrides=new Map(book.overrides);
                if(id===undefined) overrides.delete(guid);
                else overrides.set(guid,id);
                if(overrides.size>2000) {setError(t("limit"));return;}
                change({overrides});
              },true)}
          </div>)}
          {!count && <p className="bqe-empty">{c("empty.noResults")}</p>}
        </>}
        {tab==="access" && <>
          <div className="bqe-budget">
            <label>{t("budget")}
              <input inputMode="numeric" name="budget" value={book.budget} placeholder={c("status.unknown")} onChange={e=>change({budget:e.target.value})}/>
            </label>
            <span className="muted">{t("budgetHint")}</span>
          </div>
          <h3>{t("readers")} · {book.readers.length}</h3>
          <p className="muted">{t("readersHint")}</p>
          <div className="bqe-tools">{filter}</div>
          <div className="bqe-members">{members.slice(offset,end).map(m=><label key={m.id} className="bqe-check">
            <input type="checkbox" name="reader" value={m.id} checked={book.readers.includes(m.id)}
              onChange={e=>{
                const readers=e.target.checked ? [...book.readers,m.id] : book.readers.filter(id=>id!==m.id);
                if(readers.length>200) {setError(t("limit"));return;}
                change({readers});
              }}/>
            {[m.name,m.company].filter(Boolean).join(" · ")}
          </label>)}</div>
          {!count && <p className="bqe-empty">{c("empty.noResults")}</p>}
        </>}
        {count>pageSize && <div className="bqe-pages">
          <button type="button" disabled={!offset} onClick={()=>setPage(offset/pageSize-1)}>{c("actions.back")}</button>
          {offset+1}–{Math.min(count,end)} / {count}
          <button type="button" disabled={end>=count} onClick={()=>setPage(offset/pageSize+1)}>{c("actions.next")}</button>
        </div>}
      </fieldset>
      <div className="dialog-actions">
        {error ? <span className="error" role="alert">{error}</span> : notice && <span role="status">{notice}</span>}
        <button type="button" disabled={busy} onClick={onClose}>{c("actions.cancel")}</button>
        <button type="submit" className="primary" data-testid="boq-save" disabled={busy}>{busy ? c("status.saving") : t("save")}</button>
      </div>
    </form>
  </Dialog>,document.body);
}
