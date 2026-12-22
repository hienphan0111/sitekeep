import type dictionary from "../../i18n/locales/en/coordination.json";
import {formatDay,formatNumber} from "../../shared/lib/format";
import type {ReportSection,Table} from "../nni/report";
import {issues,measures,portfolioIssues,type Portfolio} from "./finance-portfolio";

type Label=keyof typeof dictionary.financePortfolio;

function printable(rows:Table){
  return rows.map(row=>row.map(v=>typeof v==="number"?formatNumber(v):v));
}

export function portfolioReport({selected,total,sharedTenders,parties,unsafe,warnings}:Portfolio,t:(key:Label)=>string){
  if(unsafe||!selected.length)return null;
  const name=(party:string)=>party.trim()||t("missingParty");
  const rows:Table=[
    [t("budget"),total.budget??"—",""],
    ...measures.map(key=>[t(key),total[key],""]),
    ...issues.filter(key=>warnings[key]>0).map(key=>[t(key),"",warnings[key]]),
  ];
  const sheet=(title:Label,keys:Label[],values:Table):ReportSection=>({
    title:t(title),headers:keys.map(k=>t(k)),rows:values,printRows:printable(values),
  });
  return {
    title:t("title"),headers:[t("metric"),t("amount"),t("count")],rows,printRows:printable(rows),
    sections:[
      sheet("byParty",["party","count","budget","revised","certified","cashPaid","outstandingAdvance","retained","due"],
        parties.map(p=>[name(p.name),p.count,p.budget??"—",p.revised,p.certified,p.cashPaid,p.outstandingAdvance,p.retained,p.due])),
      sheet("contracts",["number","contract","party","budget","original","revised","certified","cashPaid","due"],
        selected.map(r=>["#"+r.number,r.title,name(r.party),r.budget??"—",r.original,r.revised,r.certified,r.cashPaid,r.due])),
      sheet("cashFlow",["number","contract","paid","advances","refunds","recovered","outstandingAdvance","released","cashPaid"],
        selected.map(r=>["#"+r.number,r.title,r.paid,r.advances,r.refunds,r.recovered,r.outstandingAdvance,r.released,r.cashPaid])),
      sheet("offsets",["number","contract","retention","released","retained","deductions","tax","due"],
        selected.map(r=>["#"+r.number,r.title,r.retention,r.released,r.retained,r.deductions,r.tax,r.due])),
      sheet("sources",["number","contract","date","bookRevision","revision","warning"],
        selected.map(r=>["#"+r.number,r.title,formatDay(r.date),r.bookRevision,r.revision,
          portfolioIssues(r,sharedTenders).map(k=>t(k)).join(" · ")])),
    ],
  };
}
