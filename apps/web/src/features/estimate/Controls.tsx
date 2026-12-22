import {tr} from "./labels";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import type {EstimateBook,InputPrice,EstimateData,CostKind} from "@sitekeep/shared";
import {kinds,typeNames,type Calculated} from "./calculate";
import {documentsApi} from "../documents/api";

export type Quote={fileId:string;versionId:string;fileName:string;folderId:string;version:number;uploadedAt:string};
export type Tools={id:string;book:EstimateBook;report:Calculated;quotes:Quote[];
  archive:(q:Quote)=>void;save:(data:Partial<EstimateData & {editors:string[]}>)=>Promise<void>;close:()=>void};
export const origins=()=>({manual:tr("manual"),quote:tr("quotes"),norm:tr("norm")});
export const source=(id:string,q:Quote)=><a href={documentsApi.downloadUrl(id,q.versionId)}>{q.fileName} · V{q.version}</a>;
export function Source({id,p,quotes}:{id:string;p:InputPrice;quotes:Quote[]}){
  const q=quotes.find(r=>r.versionId===p.versionId);
  return <><div>{p.supplier || origins()[p.source]} {p.date && " · "+p.date}</div>
    {q ? <div className="small">{source(id,q)} {p.sheet} {p.row ? "· "+p.row : ""}</div> :
    p.versionId && <span className="ce-warn">{tr("missingOriginal")}</span>}
    {p.note && <div className="small muted">{p.note}</div>}</>;
}
export function Modal({title,close,children,wide=false,locked=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;locked?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close();},[]);
  return createPortal(<dialog ref={ref} className={"ce ce-modal"+(wide?" ce-wide":"")} aria-label={title}
    onCancel={e=>{e.preventDefault();if(!locked)close();}}>
    <header className="row"><h2 className="spacer">{title}</h2><button type="button" aria-label={tr("close")} disabled={locked} onClick={close}>×</button></header>
    {children}
  </dialog>,document.body);
}
export function Editor({title,children,close,onSave,wide,disabled=false,action=tr("saveChanges")}:{
  title:string;children:ReactNode;close:()=>void;onSave:()=>Promise<void>;wide?:boolean;disabled?:boolean;action?:string}){
  const [error,fail]=useState(""),[busy,wait]=useState(false);
  return <Modal title={title} close={close} wide={wide} locked={busy}>
    <form onSubmit={async e=>{
      e.preventDefault();if(busy||disabled)return;
      fail("");wait(true);
      try{await onSave();close();}catch(e){fail((e as Error).message);}finally{wait(false);}
    }}>
      <div className="ce-body"><fieldset disabled={busy} className="ce-fields">{children}</fieldset></div>
      <footer className="row wrap">{error && <div role="alert" className="error">{error}</div>}
        <span className="spacer"/><button type="button" disabled={busy} onClick={close}>{tr("cancel")}</button>
        <button type="submit" data-testid="estimate-save" className="primary" disabled={busy||disabled}>{busy?tr("saving"):action}</button>
      </footer>
    </form>
  </Modal>;
}
export function Num({value,set,label,max=1e12,optional=false}:{value:number|null;set:(n:number|null)=>void;label:string;max?:number;optional?:boolean}){
  return <input type="number" min={0} max={max} step="any" required={!optional} aria-label={label}
    value={value ?? ""} placeholder={tr("notSet")} onChange={e=>set(e.target.value===""?null:e.target.valueAsNumber)}/>;
}
export function Category({value,set}:{value:CostKind;set:(s:CostKind)=>void}){
  return <select value={value} aria-label={tr("rateCategory")} onChange={e=>set(e.target.value as CostKind)}>{kinds.map(k=><option key={k} value={k}>{typeNames[k]}</option>)}</select>;
}
export function Grid({headers,children,label}:{headers:string[];children:ReactNode;label:string}){
  return <div className="ce-scroll" tabIndex={0} role="region" aria-label={label}><table aria-label={label}>
    <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>;
}
export function Pager({page,set,total,size=30}:{page:number;set:(v:number)=>void;total:number;size?:number}){
  return total<=size?null:<div className="row ce-pager">
    <button type="button" className="small" disabled={!page} onClick={()=>set(page-1)}>{tr("previous")}</button>
    <span>{page*size+1}–{Math.min((page+1)*size,total)} / {total}</span>
    <button type="button" className="small" disabled={(page+1)*size>=total} onClick={()=>set(page+1)}>{tr("next")}</button>
  </div>;
}
