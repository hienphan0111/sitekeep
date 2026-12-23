import {activeNcr,siteAccepted,type SitePlan} from "@sitekeep/shared";
import {formatDay} from "../../shared/lib/format";
import {inspectionHistory,type InspectionRecord} from "./inspection-form";
import type {SiteTools} from "./tools";

type Source={entry:InspectionRecord;plan?:SitePlan;tools:Pick<SiteTools,"view"|"status">};

export function inspectionReport({tools,entry:e,plan}:Source,t:(key:keyof typeof import("../../i18n/locales/en/coordination.json")["siteInspection"])=>string){
  const title=t(e.kind)+" · "+e.code;
  const rows=[
    [t("title"),e.title],[t("status"),tools.status(e.status)],
    [t(e.kind==="itp"?"planDate":"date"),formatDay(e.date)],[t("author"),e.author]
  ];
  const itp=e.kind==="itp"?e:plan;
  if(plan)rows.push([t("plan"),plan.code+" · "+plan.title+" · "+formatDay(plan.date)]);
  if(itp)rows.push([t("activity"),itp.activity],[t("standard"),itp.standard],[t("point"),t(itp.point)]);
  if(e.kind!=="itp"){
    if(e.status==="approved")rows.push([t("acceptance"),t(siteAccepted(tools.view.entries,e.id)?"accepted":"suspended")]);
    rows.push([t("location"),e.location]);
    if(e.kind==="mir")rows.push([t("material"),e.material],[t("supplier"),e.supplier],[t("batch"),e.batch]);
  }
  if(e.note)rows.push([t("note"),e.note]);
  const ncr=e.kind==="itp"?[]:activeNcr(tools.view.entries,e.id);
  for(const n of ncr)rows.push([t("openNcr"),n.code+" · "+n.title+" · "+tools.status(n.status)]);
  const checks=()=>e.kind==="itp"?
    {title:t("criteria"),headers:[t("no"),t("criterion")],widths:[10,90],rows:e.criteria.map((label,i)=>[i+1,label])}:
    {title:t("checks"),headers:[t("no"),t("criterion"),t("result"),t("observation")],widths:[8,39,18,35],
      rows:e.checks.map((c,i)=>[i+1,c.label,t(c.result),c.note])};
  const history=()=>({title:t("history"),headers:[t("time"),t("actor"),t("event"),t("note")],widths:[18,32,20,30],
    rows:inspectionHistory(e.history,key=>t(key))});
  const summary=rows.slice();
  if(e.kind!=="itp"){
    const {link,photos}=e.evidence;
    if(e.kind==="mir"&&e.receiptId&&tools.view.costAccess)rows.push([t("receipt"),e.receiptId]);
    if(link){
      rows.push([t("version"),link.versionId]);
      if(link.guid)rows.push([t("guid"),link.guid]);
      if(link.task)rows.push([t("task"),link.task+" · "+t("revision")+" "+link.revision]);
    }
    for(const id of photos)rows.push([t("photo"),id]);
  }
  return {title,headers:[t("field"),t("value")],rows,summary,sections:()=>[checks(),history()]};
}
