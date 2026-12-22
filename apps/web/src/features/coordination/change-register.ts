import type { DesignChangeSummary, DesignPerson } from "@sitekeep/shared";

export const person = (p:DesignPerson)=>[p.name,p.company].filter(Boolean).join(" · ");
export const code = (d:DesignChangeSummary)=>"DCR-"+d.number;
export function isLate(d:DesignChangeSummary,today:string) {
  return (d.status==="review" || d.status==="approved") && d.dueDate<today;
}
export function needsMyReview(d:DesignChangeSummary,id:string) {
  return d.status==="review" && d.approvers[d.step]?.id===id;
}
export function inRegister(d:DesignChangeSummary,query:string) {
  const term=query.trim().toLowerCase();
  return !term || [code(d),d.title,d.fileName,...[d.creator,d.owner,...d.approvers].map(person)]
    .some(value=>value?.toLowerCase().includes(term));
}
export function checkState(d:DesignChangeSummary) {
  if (d.verifiedVersion===null) return "notChecked";
  if (d.status==="approved" && d.currentVersion!==d.verifiedVersion) return "outdated";
  return d.matched ? "matched" : "uncertain";
}
