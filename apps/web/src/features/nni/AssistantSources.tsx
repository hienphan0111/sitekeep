import {useState} from "react";
import {useTranslation} from "react-i18next";
import {post} from "../../shared/api/client";
import {addSource,type AssistantSource} from "./assistant-context";

type Props={url:string;disabled:boolean;selected:AssistantSource[];change:(sources:AssistantSource[])=>void};

export function AssistantSources({url,selected,change,disabled}:Props){
  const {t}=useTranslation("works",{keyPrefix:"nni"});
  const [query,find]=useState(""),[error,fail]=useState(""),[busy,wait]=useState(false);
  const [found,show]=useState<{sources:AssistantSource[];truncated:boolean}>();
  async function search(){
    if(disabled||busy||query.trim().length<2)return;
    wait(true);fail("");show(undefined);
    try{show(await post<{sources:AssistantSource[];truncated:boolean}>(url,{question:query,provider:"keyword"}));}
    catch(e){fail((e as Error).message);}
    finally{wait(false);}
  }
  const title=(s:AssistantSource)=><span><b>{s.name} · V{s.version}</b><small className="muted">{s.folder}</small></span>;
  return <details className="nni-pins">
    <summary data-testid="nni-pick-documents">{t("chooseSources")} · {selected.length} / 6</summary>
    <p className="small muted">{t("scopeHint")}</p>
    <form className="row wrap" onSubmit={e=>{e.preventDefault();void search();}}>
      <input type="search" data-testid="nni-find-documents" disabled={busy||disabled} required maxLength={120}
        aria-label={t("sourceSearch")} placeholder={t("sourceSearch")} value={query}
        onChange={e=>{find(e.target.value);show(undefined);fail("");}}/>
      <button data-testid="nni-find-button" disabled={busy||disabled||query.trim().length<2}>{t("askButton")}</button>
    </form>
    {error&&<p role="alert" className="error">{error}</p>}
    {busy&&<p role="status">…</p>}
    {found&&!found.sources.length&&<p>{t("empty")}</p>}
    {found?.sources.filter((s,i,all)=>all.findIndex(x=>x.id===s.id)===i).map(s=>
      <div key={s.id} className="nni-pin">{title(s)}
        <button type="button" className="small" disabled={disabled||addSource(selected,s)===selected} data-testid="nni-add-document"
          onClick={()=>change(addSource(selected,s))}>{t("pinDocument")}</button>
      </div>)}
    {found?.truncated&&<p className="muted small">{t("limited")}</p>}
    {!!selected.length&&<div className="nni-pinned">
      {selected.map((s,i)=><div key={s.id} className="nni-pin">
        <span>[{i+1}] {title(s)}</span>
        <button type="button" className="small" disabled={disabled} data-testid="nni-remove-document"
          onClick={()=>change(selected.filter(x=>x.id!==s.id))}>{t("unpinDocument")}</button>
      </div>)}
    </div>}
  </details>;
}
