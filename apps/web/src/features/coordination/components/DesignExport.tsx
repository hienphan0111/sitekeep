import { useTranslation } from "react-i18next";
import type { DesignChangeDetail } from "@sitekeep/shared";
import { formatDate } from "../../../shared/api/api";
import { Report } from "../../nni/ReportActions";
import { code, person } from "../change-register";

export function DesignExport({item:d}:{item:DesignChangeDetail}) {
  const {t,i18n}=useTranslation("coordination");
  const signed=new Intl.NumberFormat(i18n.language,{signDisplay:"exceptZero"});
  const row=[person(d.owner),d.dueDate,d.disciplines.map(k=>t(`scan.${k}`)).join(" · "),
    d.costVnd ?? t("proposal.unknown"),d.days ?? t("proposal.unknown"),t(`design.${d.status}`)];
  const checks=d.events.flatMap(e=>e.verification ? [e.verification] : []);
  return <Report wide compact title={code(d)+" · "+d.title}
    info={d.fileName+" · V"+d.fromVersion+" → V"+d.toVersion+" · "+t("design.author")+" · "+person(d.creator)+"\n"+t("design.estimates")}
    headers={[t("proposal.owner"),t("proposal.due"),t("proposal.disciplines"),t("proposal.cost"),t("proposal.days"),t("impact.status")]}
    widths={[23,12,18,17,14,16]} rows={[row]} printRows={[row.map(v=>typeof v==="number" ? signed.format(v) : v)]}
    sections={[
      {title:t("design.basis"),headers:[t("proposal.why"),t("proposal.impact"),t("design.files"),t("proposal.chain")],
        widths:[24,25,24,27],rows:[[d.justification,d.impact,
          d.drawings.map(f=>f.fileName+" · V"+f.version).join("\n") || "—",
          d.approvers.map((p,i)=>(i+1)+". "+person(p)).join("\n")]]},
      {title:t("proposal.elements"),headers:[t("impact.status"),t("quality.element"),"GlobalId",t("impact.floor"),t("design.result")],
        widths:[12,20,23,12,33],rows:d.targets.map(r=>[
          t(`impact.${r.kind}`),[r.name,r.ifcClass].filter(Boolean).join(" · "),r.guid,r.storey ?? t("impact.noFloor"),
          checks.map(c=>{
            const outcome=c.results.find(v=>v.guid===r.guid);
            return "V"+c.version+" · "+(outcome ? t(`design.${outcome.reason}`) : "—");
          }).join("\n") || t("design.notChecked"),
        ])},
      {title:t("design.history"),headers:[t("design.history"),t("design.dateTime"),t("design.actor"),t("design.note"),t("design.result")],
        widths:[16,15,23,31,15],rows:d.events.map(e=>[
          t(`design.${e.action}`)+(e.action==="approve" || e.action==="reject" ? " · "+t("design.level")+" "+(e.step+1) : ""),
          formatDate(e.at),person(e.actor),e.note || "—",e.verification ?
            "V"+e.verification.version+" · "+t("design.matched")+" "+e.verification.results.filter(r=>r.result==="matched").length+"/"+e.verification.results.length : "—",
        ])},
    ]}/>;
}
