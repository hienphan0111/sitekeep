import {useState} from "react";
import {useProject} from "../../app/context/project";
import type {Tools} from "./Controls";
import {tr} from "./labels";

export function FormulaExport({tools}:{tools:Tools}){
  const {code,name}=useProject();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function download(){
    setBusy(true);
    setError(false);
    try{
      const {estimateExcel}=await import("./excel-estimate");
      const bytes=await estimateExcel(tools.book,code+" · "+name+" · R"+tools.book.revision);
      const blob=new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      const url=URL.createObjectURL(blob);
      const link=document.createElement("a");
      link.href=url;
      link.download="NNI-CDE-5D-"+code.replace(/[^\p{L}\p{N}_.-]/gu,"-")+"-R"+tools.book.revision+".xlsx";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch{
      setError(true);
    }finally{setBusy(false);}
  }
  return <>
    <button type="button" className="btn small" data-testid="estimate-formulas" onClick={download}
      title={tr("exportFormulasHint")} disabled={busy || !(tools.book.prices.length || tools.book.groups.length)} aria-busy={busy}>
      {busy?tr("exportingFormulas"):tr("exportFormulas")}
    </button>
    {error && <span role="alert" className="error">{tr("exportFormulasError")}</span>}
  </>;
}
