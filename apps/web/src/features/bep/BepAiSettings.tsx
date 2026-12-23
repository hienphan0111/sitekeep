import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { BimAiPolicy } from "@sitekeep/shared";
import { bepApi } from "./api";

export function BepAiSettings({ai,projectId,saved}:{ai:BimAiPolicy;projectId:string;saved():void}) {
  const {t} = useTranslation("bep");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function change() {
    if (!window.confirm(t(ai.allowExternal?"revokeAsk":"allowAsk"))) return;
    setBusy(true);
    setError("");
    try { await bepApi.allowExternal(projectId,!ai.allowExternal); saved(); }
    catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  return <details className="bep-settings">
    <summary>{t("projectAi")}</summary>
    <p>{t("policyScope")}</p>
    {(!ai.systemAllows || !ai.enabled) && <p className="notice">{t("blocked")}</p>}
    <button type="button" disabled={busy || (!ai.allowExternal && (!ai.systemAllows || !ai.enabled))} onClick={()=>void change()}>
      {t(ai.allowExternal?"revoke":"allow")}
    </button>
    {error && <p role="alert" className="error">{error}</p>}
  </details>;
}
