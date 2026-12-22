import type { ImpactSum, ModelImpactRow } from "@sitekeep/shared";

export const metrics = ["count","volume","area","length"] as const;
export type Metric = typeof metrics[number];
export const reasons = ["geometry","placement","properties"] as const;
export const kinds = ["all","added","changed","removed"] as const;

export function modelPairs<T extends {fileId:string; fileName:string; version:number}>(versions:T[]) {
  const groups=new Map<string,T[]>();
  for (const v of versions) {
    if (!/\.ifc$/i.test(v.fileName)) continue;
    const list=groups.get(v.fileId) ?? [];
    list.push(v);
    groups.set(v.fileId,list);
  }
  return [...groups.values()].filter(g=>g.length>1).map(g=>g.sort((a,b)=>b.version-a.version));
}

export function coverage(side:ImpactSum,key:Metric) {
  return key==="count" ? side.count : side[`${key}Count`];
}

export function measurements(before:ImpactSum,after:ImpactSum,key:Metric) {
  const a=coverage(before,key)===before.count ? before[key] : null;
  const b=coverage(after,key)===after.count ? after[key] : null;
  const round=(n:number|null)=>n===null ? null : Number(n.toFixed(6));
  return [round(a),round(b),a===null || b===null ? null : round(b-a)] as const;
}

export function matchesChange(r:ModelImpactRow,kind:typeof kinds[number],reason:"all"|typeof reasons[number],
  floor:string|null|undefined,query:string) {
  if (kind!=="all" && r.kind!==kind || reason!=="all" && !r[reason]) return false;
  if (floor!==undefined && r.before?.storey!==floor && r.after?.storey!==floor) return false;
  const term=query.trim().toLowerCase();
  return !term || [r.name,r.ifcClass,r.guid,...r.changes.map(c=>c.prop)].some(s=>s?.toLowerCase().includes(term));
}

export function viewerLink(pid:string,from:string,to:string,row?:Pick<ModelImpactRow,"guid"|"kind"> & {ambiguous?:boolean}) {
  if (row?.ambiguous) return null;
  const query=new URLSearchParams({v:to+","+from,cmp:from+","+to,ghost:"1"});
  if (row) {
    query.set("focusChange",row.guid);
    query.set("changeKind",row.kind);
  }
  return "/projects/"+pid+"/viewer?"+query;
}
