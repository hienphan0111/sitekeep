import type {EstimateData, EstimateNorm, EstimateWork} from "@sitekeep/shared";
import {calculateEstimate, kinds, norm, uuid} from "./calculate";

export type Discipline=EstimateNorm["discipline"];
type Recipe=Pick<EstimateWork,"code"|"name"|"unit"|"parts"|"extra">;

function copyRecipe({code,name,unit,parts,extra}:Recipe) {
  return {code:code.trim(),name:name.trim(),unit:unit.trim(),parts:parts.map(p=>({...p})),extra:{...extra}};
}

export function normFromWork(work:EstimateWork,discipline:Discipline,reference:string,ifcClasses:string[],id:string=uuid()):EstimateNorm {
  return {...copyRecipe(work),id,discipline,reference:reference.trim(),ifcClasses:[...ifcClasses]};
}

export function workFromNorm(recipe:EstimateNorm,group:string,id:string=uuid()):EstimateWork {
  return {...copyRecipe(recipe),id,group,quantity:null,row:0};
}

// Calculate recipes against live project inputs without adding anything to project quantities.
export function normPrices(data:EstimateData) {
  const works=(data.norms ?? []).map(n=>workFromNorm(n,"",n.id));
  return new Map(calculateEstimate({...data,groups:[],works}).works.map(r=>[r.work.id,r.unitPrice]));
}

// One workbook can repeat a code across quantities, with different resource breakdowns.
function signature(w:Recipe) {
  return JSON.stringify([norm(w.code),norm(w.name),norm(w.unit),kinds.map(k=>w.extra[k]),
    w.parts.map(p=>JSON.stringify([p.input,p.usage,p.factor])).sort()]);
}
export function importableWorks(data:EstimateData,discipline:Discipline,group:string) {
  const seen=new Set((data.norms ?? []).filter(n=>n.discipline===discipline).map(signature));
  return data.works.filter(w=>{
    if (w.group!==group || !w.parts.length) return false;
    const key=signature(w);
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}
