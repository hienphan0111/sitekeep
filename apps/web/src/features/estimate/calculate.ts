import {tr} from "./labels";
import type {CostKind,EstimateData,EstimateWork,InputPrice} from "@sitekeep/shared";

export const kinds:CostKind[]=["material","equipment","labor","machine"];
export const typeNames={
  get material(){return tr("material");},get equipment(){return tr("equipment");},
  get labor(){return tr("labor");},get machine(){return tr("machine");},
};
export const zero=()=>({material:0,equipment:0,labor:0,machine:0});
export const value=(n:number|null|undefined)=>n==null ? "—" : n.toLocaleString("vi-VN",{maximumFractionDigits:6});
export const money=(n:number|null|undefined)=>n==null ? "—" : Math.round(n).toLocaleString("vi-VN");
export const uuid=()=>crypto.randomUUID();
export const priceName=(p:InputPrice)=>[p.code,p.name,p.unit,p.supplier,p.date].filter(Boolean).join(" · ");
export const norm=(s:string)=>s.trim().toLowerCase().normalize("NFC").replace(/\s+/g," ");
export const sameUnit=(a:string,b:string)=>norm(a).replace(/²/g,"2").replace(/³/g,"3")===norm(b).replace(/²/g,"2").replace(/³/g,"3");
const safe=(n:number)=>Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER;
const sum=(r:Record<CostKind,number>)=>kinds.reduce((s,k)=>s+r[k],0);

// Keep the precision of the consumption and source rate until the final cost roll-up.
export function calculateEstimate(data:EstimateData){
  const prices=new Map(data.prices.map(p=>[p.id,p]));
  const consumption=new Map<string,number|null>();
  function line(w:EstimateWork){
    const rates=zero();
    let complete=w.parts.length>0;
    for(const part of w.parts){
      const p=prices.get(part.input);
      if(!p){complete=false;continue;}
      const n=part.usage*part.factor;
      const previous=consumption.get(p.id);
      const subtotal=previous===null || w.quantity===null ? null : (previous ?? 0)+n*w.quantity;
      consumption.set(p.id,subtotal===null || !safe(subtotal) ? null : subtotal);
      if(p.price===null){complete=false;continue;}
      rates[p.kind]+=n*(p.price+p.freight);
    }
    for(const k of kinds) rates[k]*=1+w.extra[k]/100;
    const unitPrice=complete && safe(sum(rates)) ? sum(rates) : null;
    const amount=unitPrice!==null && w.quantity!==null && safe(unitPrice*w.quantity) ? unitPrice*w.quantity : null;
    return {work:w,rates,unitPrice,amount};
  }
  const works=data.works.map(line);
  const byGroup=new Map<string,typeof works>();
  for(const w of works){
    const list=byGroup.get(w.work.group) ?? [];
    list.push(w); byGroup.set(w.work.group,list);
  }
  const groups=data.groups.map(g=>{
    const rows=byGroup.get(g.id) ?? [];
    const costs=zero();
    for(const r of rows)if(r.amount!==null)for(const k of kinds)costs[k]+=r.rates[k]*r.work.quantity!;
    const direct=sum(costs);
    const overhead=direct*g.overhead/100, other=direct*g.other/100;
    const profit=(direct+overhead+other)*g.profit/100;
    const preTax=direct+overhead+other+profit,vat=preTax*g.vat/100;
    const temporary=(preTax+vat)*g.temporary/100;
    const total=preTax+vat+temporary;
    const missing=rows.filter(r=>r.amount===null).length;
    const ready=rows.length>0 && !missing && safe(total);
    return {group:g,rows,costs,missing,direct:ready ? direct : null,overhead,other,profit,preTax,vat,temporary,
      amount:ready ? total : null};
  });
  const raw=groups.reduce((s,g)=>s+(g.amount ?? 0),0);
  const total=groups.length && groups.every(g=>g.amount!==null) && safe(raw) &&
    groups.reduce((n,g)=>n+g.rows.length,0)===works.length ? Math.round(raw) : null;
  return {prices,works,groups,consumption,total};
}
export type Calculated=ReturnType<typeof calculateEstimate>;
