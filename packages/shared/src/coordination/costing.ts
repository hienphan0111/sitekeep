import type {CostKind,EstimateData,EstimateWork,MachineShift,CostContent,CostScope} from "./estimates.js";
const kinds:CostKind[]=["material","equipment","labor","machine"];
const zero=()=>({material:0,equipment:0,labor:0,machine:0});
// Restore a half-dong tie lost to a single floating-point multiplication (0.145 × 100).
// Keep the unrounded precision throughout the estimate and only round at a monetary boundary.
export function roundDong(n:number){
  const x=Math.abs(n),fraction=x-Math.floor(x);
  const tie=fraction>0 && fraction<0.5 && 0.5-fraction<=Number.EPSILON*x;
  return Math.sign(n)*(tie ? Math.ceil(x) : Math.round(x));
}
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
    const direct=rows.reduce((n,r)=>n+(r.amount ?? 0),0);
    const {overhead,other,profit,preTax,vat,temporary,total}=charges(direct,g);
    const missing=rows.filter(r=>r.amount===null).length;
    const ready=rows.length>0 && !missing && safe(total);
    return {group:g,rows,costs,missing,direct:ready ? direct : null,overhead,other,profit,preTax,vat,temporary,
      amount:ready ? total : null};
  });
  const raw=groups.reduce((s,g)=>s+(g.amount ?? 0),0);
  const total=groups.length && groups.every(g=>g.amount!==null) && safe(raw) &&
    groups.reduce((n,g)=>n+g.rows.length,0)===works.length ? roundDong(raw) : null;
  return {prices,works,groups,consumption,total};
}

function charges(direct:number,g:CostScope){
    const overhead=direct*g.overhead/100, other=direct*g.other/100;
    const profit=(direct+overhead+other)*g.profit/100;
    const preTax=direct+overhead+other+profit,vat=preTax*g.vat/100;
    const temporary=(preTax+vat)*g.temporary/100;
    const total=preTax+vat+temporary;
    return {direct,overhead,other,profit,preTax,vat,temporary,total};
}

export function shiftBreakdown(m:MachineShift){
  const base=m.cost/m.shifts/100;
  const residual=m.cost>=m.salvageThreshold ? m.salvage : 0;
  return {depreciation:base*(1-residual/100)*m.depreciation,repair:base*m.repair,other:base*m.other,
    fuel:m.usage*m.fuelPrice*m.factor,labor:m.operators*m.wage};
}
export function machineAmount(m:MachineShift){
  if(m.shifts<=0 || m.salvage>100 || Object.values(m).some(n=>typeof n==="number"&&(!Number.isFinite(n)||n<0||n>1e12)))return null;
  const total=roundDong(Object.values(shiftBreakdown(m)).reduce((s,n)=>s+n,0));
  return safe(total)&&total<=1e12 ? total : null;
}

export function ledgerTotals(content:CostContent){
  const sums=new Map(content.scopes.map(s=>[s.id,0]));
  if(!content.lines.length || sums.size!==content.scopes.length || !Number.isSafeInteger(content.adjustment))return null;
  const ids=new Set<string>(),used=new Set<string>();
  for(const line of content.lines){
    if(ids.has(line.id)||!sums.has(line.group)||line.quantity<0||line.rate<0||!safe(line.rate)||!safe(line.quantity))return null;
    ids.add(line.id);
    used.add(line.group);
    sums.set(line.group,sums.get(line.group)!+line.quantity*line.rate);
  }
  if(used.size!==sums.size)return null;
  const groups=content.scopes.map(scope=>({scope,...charges(sums.get(scope.id)!,scope)}));
  const subtotal=roundDong(groups.reduce((sum,c)=>sum+c.total,0)),total=subtotal+content.adjustment;
  return safe(subtotal)&&safe(total)&&total>=0 ? {groups,subtotal,total} : null;
}

export function freezeEstimate(data:EstimateData):CostContent|null{
  const result=calculateEstimate(data);
  if(result.total===null)return null;
  const lines=result.works.map(({work:w,unitPrice})=>({id:w.id,group:w.group,code:w.code,name:w.name,unit:w.unit,
    quantity:w.quantity!,rate:unitPrice!}));
  const scopes=data.groups.map(({id,name,overhead,other,profit,vat,temporary})=>({id,name,overhead,other,profit,vat,temporary}));
  const frozen={lines,scopes,adjustment:0,note:"",date:"",party:""};
  return ledgerTotals(frozen)?.total===result.total ? frozen : null;
}
