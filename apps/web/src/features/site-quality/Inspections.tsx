import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import {activeNcr,previewSite,type SitePlan,type SiteState} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {Grid,Pager} from "../estimate/Controls";
import {inspectionMatches,type InspectionRecord} from "./inspection-form";
import {InspectionEditor} from "./inspection-editor";
import {InspectionPrint,InspectionReview,type ReviewMode} from "./inspection-record";
import type {SiteTools} from "./tools";
import "../estimate/field-cert.css";
import "./inspection-ui.css";

type Props={tools:SiteTools;mode:InspectionRecord["kind"]};
type Panel={action:"edit";entry?:InspectionRecord}|{action:ReviewMode;entry:InspectionRecord};
const states:SiteState[]=["draft","submitted","returned","approved"];

export function Inspections(props:Props){
  return <Register {...props} key={[props.tools.id,props.mode,props.tools.selected].join("/")}/>;
}

function Register({tools,mode}:Props){
  const {t}=useTranslation("coordination",{keyPrefix:"siteInspection"});
  const {view,selected}=tools;
  const [panel,open]=useState<Panel>();
  const [query,find]=useState(""),[status,filter]=useState(""),[page,go]=useState(0);
  const canWrite=view.editor||view.admin;
  const plans=useMemo(()=>new Map(view.entries.filter((e):e is SitePlan=>e.kind==="itp"&&e.status==="approved")
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(e=>[e.id,e])),[view.entries]);
  const entries=useMemo(()=>view.entries.filter((e):e is InspectionRecord=>e.kind===mode)
    .sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)||b.updatedAt.localeCompare(a.updatedAt)),[view.entries,mode,selected]);
  const matches=entries.filter(e=>{
    if(status&&status!==e.status)return false;
    if(!query)return true;
    const extra=e.kind==="itp"?[e.activity,e.standard,...e.criteria]:[e.location,plans.get(e.planId)?.code];
    if(e.kind==="mir")extra.push(e.material,e.batch,e.supplier);
    return inspectionMatches(query,[e.code,e.title,e.author,...extra]);
  });
  const blocked=mode!=="itp"&&!plans.size;
  const headers=[t(mode),t(mode==="itp"?"activity":"plan"),t("checks"),t("status"),t("actions")];
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1));
  const shared={close:()=>open(undefined),tools:{...tools,send:async (cmd:Parameters<SiteTools["send"]>[0])=>{
    await tools.send(cmd);go(0);find("");filter("");
  }}};
  return <section className="card ce-panel fc-table qi-list">
    <div className="row wrap ce-heading">
      <h2 className="spacer">{t(mode)}</h2>
      {canWrite&&<button type="button" className="primary" data-testid="qi-new" disabled={blocked}
        onClick={()=>open({action:"edit"})}>{t("create",{type:mode.toUpperCase()})}</button>}
    </div>
    {blocked&&<div className="ce-tip">{t("needPlan")}</div>}
    <div className="row wrap ce-tools">
      <input type="search" value={query} aria-label={t("search")} placeholder={t("search")} onChange={e=>{find(e.target.value);go(0);}}/>
      <select value={status} aria-label={t("status")} onChange={e=>{filter(e.target.value);go(0);}}>
        <option value="">{t("all")}</option>
        {states.map(s=><option key={s} value={s}>{tools.status(s)}</option>)}
      </select>
      <b>{matches.length} / {entries.length}</b>
    </div>
    {!matches.length?<p className="muted">{t(entries.length?"noMatches":"empty")}</p>:
      <Grid label={t(mode)} headers={headers}>
        {matches.slice(current*30,current*30+30).map(e=>{
          const plan=e.kind==="itp"?undefined:plans.get(e.planId);
          const editable=canWrite&&(e.status==="draft"||e.status==="returned");
          const review=view.admin&&e.status==="submitted";
          const submit=editable&&previewSite(view,{action:"submit",id:e.id});
          const approve=review&&previewSite(view,{action:"approve",id:e.id,note:""});
          const issue=submit||approve;
          const failed=e.kind!=="itp"&&e.checks.filter(c=>c.result==="fail").length;
          const ncr=e.kind==="itp"?[]:activeNcr(view.entries,e.id);
          const suspended=e.status==="approved"&&ncr.length>0;
          const returned=e.status==="returned"?e.history.at(-1)?.note:"";
          return <tr key={e.id} data-testid="qi-entry" aria-current={selected===e.id?"true":undefined}>
            <td className="ce-text"><strong>{e.code}</strong> · {e.title}
              <small>{formatDay(e.date)} · {e.author}</small>
              {e.kind==="mir"&&<small>{e.material} · {e.batch} · {e.supplier}</small>}</td>
            <td className="ce-text">{e.kind==="itp"?<>{e.activity}<small>{t(e.point)}</small></>:
              <>{plan&&<button type="button" className="small" onClick={()=>tools.open(plan)}>{plan.code}</button>}
                <small>{e.location}</small></>}</td>
            <td data-label={headers[2]}>{e.kind==="itp"?e.criteria.length:
              <>{e.checks.filter(c=>c.result!=="pending").length} / {e.checks.length}
                {!!failed&&<small className="ce-warn">{t("fail")} · {failed}</small>}
                {!!ncr.length&&<small className="ce-warn">{t("openNcr")} · {ncr.length}</small>}
                {ncr.slice(0,1).map(n=><button key={n.id} type="button" className="small" onClick={()=>tools.open(n)}>{n.code}</button>)}</>}</td>
            <td data-label={headers[3]}><span className={"fc-status "+(e.status==="returned"||suspended?"rejected":e.status)}>{tools.status(e.status)}</span>
              {suspended&&<small className="ce-warn" data-testid="qi-suspended">{t("suspended")}</small>}
              {returned&&<small className="qi-reason">{returned}</small>}
              {issue&&<small className="ce-warn">{tools.issue(issue)}</small>}</td>
            <td><div className="fc-actions">
              <button type="button" className="small" data-testid="qi-details" onClick={()=>open({action:"details",entry:e})}>{t("details")}</button>
              {editable&&<>
                <button type="button" className="small" data-testid="qi-edit" onClick={()=>open({action:"edit",entry:e})}>{t("edit")}</button>
                <button type="button" className="small primary" disabled={!!submit} data-testid="qi-submit" onClick={()=>open({action:"submit",entry:e})}>{t("submit")}</button>
              </>}
              {review&&<>
                <button type="button" className="small primary" disabled={!!approve} data-testid="qi-approve" onClick={()=>open({action:"approve",entry:e})}>{t("approve")}</button>
                <button type="button" className="small" data-testid="qi-return" onClick={()=>open({action:"return",entry:e})}>{t("return")}</button>
              </>}
              <InspectionPrint tools={tools} entry={e} plan={plan}/>
            </div></td>
          </tr>;
        })}
      </Grid>}
    <Pager total={matches.length} page={current} set={go}/>
    {panel&&(panel.action==="edit"?
      <InspectionEditor {...shared} entry={panel.entry} mode={mode} plans={[...plans.values()]}/>:
      <InspectionReview {...shared} action={panel.action} entry={panel.entry} plan={panel.entry.kind!=="itp"?plans.get(panel.entry.planId):undefined}/>)}
  </section>;
}
