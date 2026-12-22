import type { QualityHistory } from "@sitekeep/shared";

export function unitMetrics(history:QualityHistory[],revision:number) {
  const seen = new Set<string>();
  const units = new Map<string|null,{models:number;score:number;count:number;fixed:number;remaining:number;uncertain:number}>();
  for (const row of history) {
    if (!row.current || row.revision!==revision || seen.has(row.fileId)) continue;
    seen.add(row.fileId);
    const unit = units.get(row.companyId) ?? { models:0, score:0, count:0, fixed:0, remaining:0, uncertain:0 };
    unit.models++;
    unit.score+=row.score;
    unit.count+=row.count;
    if (row.base && !row.incomplete) {
      unit.fixed+=row.fixed;
      unit.remaining+=row.remaining;
      unit.uncertain+=row.uncertain;
    }
    units.set(row.companyId,unit);
  }
  return [...units].map(([companyId,u])=>{
    const total=u.fixed+u.remaining+u.uncertain;
    return { companyId,...u,score:Math.round(10*u.score/u.models)/10,percent:total ? Math.round(1000*u.fixed/total)/10 : null };
  });
}
