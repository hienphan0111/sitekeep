import type { BoqLine } from "@sitekeep/shared";

export function groupModels<T extends {fileId:string;fileName:string;version:number}>(versions:T[]) {
  const groups=new Map<string,T[]>();
  for (const version of versions) {
    if (!/\.ifc$/i.test(version.fileName)) continue;
    const list=groups.get(version.fileId) ?? [];
    list.push(version);
    groups.set(version.fileId,list);
  }
  return [...groups.values()].map(rows=>rows.sort((a,b)=>b.version-a.version));
}

export function reportUrl(pid:string,to:string,from?:string,changeId?:string) {
  const query=new URLSearchParams({to});
  if (from) query.set("from",from);
  if (changeId) query.set("changeId",changeId);
  return "/projects/"+pid+"/coordination/boq?"+query;
}

export function budgetPosition(budget:number|null,total:number|null) {
  if (total===null || budget===null) return null;
  return {remaining:budget-total,percent:budget===0 ? null : total/budget*100};
}

export function compareLines(before:BoqLine[]|null,after:BoqLine[]) {
  const first=new Map(before?.map(line=>[line.code,line]));
  const second=new Map(after.map(line=>[line.code,line]));
  const codes=new Set([...first.keys(),...second.keys()]);
  return [...codes].sort().map(code=>{
    const a=first.get(code),b=second.get(code);
    const {name,unit,price,source}=(b ?? a)!;
    const old=a ? a.amount : before ? 0 : null;
    const current=b ? b.amount : 0;
    return {code,name,unit,price,source,beforeQuantity:a ? a.quantity : before ? 0 : null,
      afterQuantity:b ? b.quantity : 0,before:old,after:current,delta:old===null || current===null ? null : current-old};
  });
}
export type ComparedLine=ReturnType<typeof compareLines>[number];

export function unitLabel(unit:BoqLine["unit"],count:string) {
  return unit==="count" ? count : {volume:"m³",area:"m²",length:"m"}[unit];
}
