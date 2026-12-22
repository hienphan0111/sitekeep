import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { QualityHistory } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { api, formatDate } from "../../../shared/api/api";
import { get } from "../../../shared/api/client";
import { unitMetrics } from "../quality-history";

export function QualityTimeline({revision,tick,refresh,show,disabled}:{
  revision:number; tick:number; refresh():void; show(id:string):void; disabled:boolean;
}) {
  const { t,i18n } = useTranslation("coordination");
  const project = useProject();
  const history = useLoad(()=>get<QualityHistory[]>("/projects/"+project.id+"/model-quality/history"),[project.id,tick]);
  const companies = useLoad(()=>api.projectCompanies(project.id),[project.id,tick]);
  const units = new Map(companies.data?.map(c=>[c.id,c.name]));
  const name = (id:string|null)=>units.get(id ?? "") || t("scan.noUnit");
  const [unit,setUnit] = useState<string>();
  const rows = history.data ?? [];
  const metrics = unitMetrics(rows,revision);
  const selected = rows.filter(r=>unit===undefined || (r.companyId ?? "")===unit);
  return <section className="card qa-history">
    <div className="row wrap">
      <h2>{t("followup.title")}</h2>
      <button className="small" onClick={refresh}>{t("scan.refresh")}</button>
      {unit!==undefined && <button className="small" onClick={()=>setUnit(undefined)}>{t("scan.all")}</button>}
    </div>
    {(history.error || companies.error) && <p className="error">{history.error || companies.error}</p>}
    {history.data && !rows.length && <p className="muted">{t("followup.noHistory")}</p>}
    {!!metrics.length && <>
      <p className="small muted">{t("followup.notes")}</p>
      <div className="quality-table"><table className="qa-units">
        <thead><tr><th>{t("scan.designer")}</th><th>{t("followup.models")}</th><th>{t("followup.avg")}</th>
          <th>{t("quality.errors")}</th><th>{t("followup.fixed")}</th><th>{t("followup.uncertain")}</th><th>{t("followup.ratio")}</th></tr></thead>
        <tbody>{metrics.map(m=>{
          const id=m.companyId ?? "";
          return <tr key={id}>
            <td><button className={"small"+(id===unit?" primary":"")} aria-pressed={id===unit} onClick={()=>setUnit(id===unit?undefined:id)}>{name(m.companyId)}</button></td>
            <td>{m.models}</td><td>{m.score.toLocaleString(i18n.language)}</td><td>{m.count}</td><td>{m.fixed}</td><td>{m.uncertain}</td>
            <td>{m.percent===null ? "—" : <><progress aria-label={name(m.companyId)} value={m.percent} max={100}/> {m.percent.toLocaleString(i18n.language)}%</>}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </>}
    {!!rows.length && <>
      <h2>{t("followup.history")} · {selected.length}</h2>
      <div className="quality-table"><table className="qa-versions">
        <thead><tr><th>{t("scan.model")}</th><th>{t("scan.designer")}</th><th>{t("followup.revision")}</th>
          <th>{t("quality.score")}</th><th>{t("quality.errors")}</th><th>{t("followup.fixed")}</th><th>{t("followup.added")}</th><th>{t("followup.uncertain")}</th></tr></thead>
        <tbody>{selected.map((row,i)=><tr key={i}>
          <td><button className="small" title={t("followup.recheck")} disabled={disabled} onClick={()=>show(row.versionId)}>
            {row.fileName} · V{row.version}</button>
            <small>{formatDate(row.createdAt)} {row.automatic && t("scan.automatic")}</small>
          </td>
          <td>{name(row.companyId)}</td><td>{row.revision}</td><td><b>{row.score}</b></td><td>{row.count}</td>
          <td>{!row.base || row.incomplete ? "—" : row.fixed}</td><td>{!row.base || row.incomplete ? "—" : row.added}</td>
          <td>{row.base ? row.uncertain : "—"}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
