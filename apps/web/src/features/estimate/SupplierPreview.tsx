import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {InputPrice} from "@sitekeep/shared";
import {Editor,Grid,Source,type Tools} from "./Controls";
import {money,value} from "./calculate";
import {tr} from "./labels";
import {delivered,exactMatch,previewSource,priceDifference} from "./supplier";

export function SupplierPreview({tools,base,target,revision,close}:{
  tools:Tools;base:InputPrice;target:InputPrice;revision:number;close:()=>void;
}){
  const {t}=useTranslation("coordination",{keyPrefix:"supplier"});
  const {book,report,id,quotes}=tools;
  const [selected,pick]=useState<Set<string>>(new Set());
  const [verified,verify]=useState(false);
  const alternate=!exactMatch(base,target);
  const stale=revision!==book.revision;
  const related=useMemo(()=>report.works.filter(({work})=>work.parts.some(p=>p.input===base.id)),[report,base.id]);
  const groups=useMemo(()=>new Map(book.groups.map(g=>[g.id,g.name])),[book.groups]);
  const preview=useMemo(()=>previewSource(book,base.id,target.id,selected),[book,base.id,target.id,selected]);
  const amounts=new Map(preview?.report.works.map(({work,amount})=>[work.id,amount]));
  const after=preview ? preview.report.total : report.total;
  const {delta}=priceDifference(report.total,after);
  const disabled=stale || !preview || (alternate && !verified);
  return <Editor wide title={t("swap")} close={close} action={t("apply")} disabled={disabled}
    onSave={async()=>{if(!disabled && preview)await tools.save({works:preview.works});}}>
    <div className="supplier-pair">
      {[base,target].map(p=><div key={p.id}>
        <span className="muted">{t(p===base?"before":"after")}</span>
        <strong>{[p.code,p.name].filter(Boolean).join(" · ")} · {value(delivered(p))} {tr("currencyPer")}{p.unit}</strong>
        <Source {...{p,id,quotes}}/>
      </div>)}
    </div>
    <p>{t("swapHint")}</p>
    {alternate && <div className="ce-warning"><label className="ce-check">
      <input type="checkbox" data-testid="supplier-confirm" checked={verified} onChange={e=>verify(e.target.checked)}/>
      {t("verify")}
    </label></div>}
    <label className="ce-check"><input type="checkbox" checked={!!related.length && selected.size===related.length}
      onChange={e=>pick(new Set(e.target.checked ? related.map(r=>r.work.id) : []))}/>
      {t("allWorks")} · {selected.size}/{related.length}
    </label>
    <div className="supplier-work"><Grid label={tr("workItems")} headers={[tr("workItems"),tr("section"),tr("quantity"),t("before"),t("after"),tr("variance")]}>
      {related.map(({work:w,amount})=>{
        const checked=selected.has(w.id),next=checked ? amounts.get(w.id)??null : amount;
        return <tr key={w.id}>
          <td className="ce-text"><label className="ce-check">
            <input type="checkbox" data-testid="supplier-work" value={w.id} checked={checked} onChange={e=>{
              const next=new Set(selected);
              if(e.target.checked)next.add(w.id);else next.delete(w.id);
              pick(next);
            }}/>
            {[w.code,w.name].filter(Boolean).join(" · ")}
          </label></td>
          <td>{groups.get(w.group)}</td>
          <td className="ce-number" data-label={tr("quantity")}>{value(w.quantity)} {w.unit}</td>
          <td className="ce-number" data-label={t("before")}>{money(amount)}</td>
          <td className="ce-number" data-label={t("after")}>{money(next)}</td>
          <td className="ce-number" data-label={tr("variance")}>{money(priceDifference(amount,next).delta)}</td>
        </tr>;
      })}
    </Grid></div>
    <div aria-live="polite" className="ce-tip">
      <strong>{tr("estimatedTotal")} · {money(report.total)} → {money(after)}</strong>
      <div>{tr("variance")} · {money(delta)} · {delta===null ? tr("incomplete") : tr("includesTax")}</div>
    </div>
    {stale && <p role="alert" className="ce-warning">{tr("staleEstimate")}</p>}
  </Editor>;
}
