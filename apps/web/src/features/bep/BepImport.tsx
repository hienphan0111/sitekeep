import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { BimDraftInput, BimImport } from "@sitekeep/shared";
import { Dialog } from "../../shared/ui/Dialog";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { bepApi } from "./api";
import { importDraft } from "./analysis";

type Props = {
  projectId:string; draft:BimDraftInput; mode:"new"|"append"; replacing:boolean;
  onApply(draft:BimDraftInput,id:string,message:string):void;
  onClose():void;
};

export function BepImport({projectId,draft,mode,replacing,onApply,onClose}:Props) {
  const {t} = useTranslation(["bep","common"]);
  const [data,setData] = useState<BimImport|null>(null);
  const [file,setFile] = useState<File>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const append = mode==="append";
  const index = append ? draft.sections.length : 0;
  async function read() {
    if (!file || busy) return;
    setError("");
    setBusy(true);
    try { setData(await bepApi.extract(projectId,file)); }
    catch(e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function accept() {
    if (!data || !file) return;
    const next = importDraft(draft,data.sections,mode);
    if (!append) next.title = file.name.replace(/\.(docx|pdf)$/i,"").trim().slice(0,200) || draft.title;
    onApply(next,next.sections[index].id,t("imported",{count:data.sections.length}));
  }
  const tooMany = !!data && index+data.sections.length>40;
  const close = () => { if (!busy) onClose(); };
  return <Dialog wide title={t(append?"appendFile":"importFile")} onClose={close}>
    <div className="bep-editor bep-import">
      <strong className="bep-stamp">{t(`kind.${draft.kind}`)}</strong>
      <p>{t("importIntro")}</p>
      {replacing && !append && <p className="notice">{t("replacement")}</p>}
      <label>{t("selectFile")}
        <input type="file" accept=".docx,.pdf" disabled={busy} onChange={e=>{
          const chosen = e.target.files?.[0];
          setData(null);
          const invalid = chosen && (!/\.(docx|pdf)$/i.test(chosen.name) || !chosen.size || chosen.size>15*1024*1024);
          setFile(invalid?undefined:chosen);
          setError(invalid?t("fileLimit"):"");
        }}/>
      </label>
      {busy && <LoadingIndicator />}
      {error && <p className="error" role="alert">{error}</p>}
      {data && <>
        <h3 role="status">{t("reviewImport",{count:data.sections.length})}</h3>
        <p>{t("checkSource")}</p>
        {data.warnings.map(code=><p className="notice" key={code}>{t(`warnings.${code}`,{defaultValue:t("checkSource")})}</p>)}
        {tooMany && <p className="error" role="alert">{t("notEnough",{count:40-index})}</p>}
        {data.sections.map((s,i)=><details key={s.id} open={i===0} className="bep-excerpt">
          <summary>§{index+i+1} · {s.title}</summary><p>{s.body}</p>
        </details>)}
      </>}
    </div>
    <div className="dialog-actions">
      <button type="button" onClick={close} disabled={busy}>{t("common:actions.cancel")}</button>
      {data ? <button className="primary" type="button" disabled={tooMany} onClick={accept}>{t("toEditor")}</button> :
        <button className="primary" type="button" disabled={!file || busy} onClick={()=>void read()}>{t("readFile")}</button>}
    </div>
  </Dialog>;
}
