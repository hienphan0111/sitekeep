import type {BoqSide,ExecutionView} from "@sitekeep/shared";
import {cashflow,statusAt,validate,type Plan} from "../timeline/timeline";

/** Keep the task counts visible when the separate BOQ is missing, incomplete or restricted. */
export function planStatus(plan:Plan,side:BoqSide|null){
  const {tasks,asOf,elements}=plan;
  if(!asOf||!tasks.length||validate(tasks,asOf,new Set(elements.map(e=>e.guid))))return null;
  const linked=tasks.reduce((n,t)=>n+t.guids.length,0);
  const flow=linked && side ? cashflow(tasks,asOf,side) : null;
  const valuation=flow ? {scheduled:flow.scheduled,unscheduled:flow.unscheduled,
    earned:flow.atDate.earned!,planned:flow.atDate.planned} : null;
  return {asOf,total:tasks.length,linked,valuation,
    done:tasks.filter(t=>t.progress>=100).length,
    late:tasks.filter(t=>statusAt(t,asOf,asOf,"actual")==="late").length};
}

export function budgetStatus(budget:number|null,revised:number){
  if(budget===null)return null;
  return {balance:budget-revised,ratio:budget>0?revised/budget:null};
}

type Movement={month:string;change:number;claim:number;payment:number};

/** The effective date is the document date. Filter by day before grouping by month. */
export function contractHistory({entries,contract,finance}:ExecutionView,asOf?:string){
  if(asOf && asOf<contract.content.date)return null;
  const activity=new Map<string,Movement>();
  for(const item of entries){
    if(item.status!=="approved" || (asOf && item.date>asOf))continue;
    const month=item.date.slice(0,7);
    const row=activity.get(month)??{month,change:0,claim:0,payment:0};
    if(item.kind==="payment")row.payment+=item.amount;
    else if(item.value===null)return null;
    else if(item.kind==="certificate")row.claim+=item.value;
    else row.change+=item.value;
    activity.set(month,row);
  }
  let offsets=0,otherCash=0;
  for(const e of finance??[]){
    if(e.status!=="approved" || (asOf && e.date>asOf))continue;
    if(e.kind==="request"){
      offsets+=e.recovery+e.retention+e.deduction+e.tax;
      continue;
    }
    const amount=e.kind==="refund"?-e.amount:e.amount;
    const month=e.date.slice(0,7);
    const row=activity.get(month)??{month,change:0,claim:0,payment:0};
    row.payment+=amount;
    otherCash+=amount;
    activity.set(month,row);
  }
  let revised=contract.total,certified=0,paid=0;
  const months=[...activity.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(row=>{
    revised+=row.change;
    certified+=row.claim;
    paid+=row.payment;
    return {...row,revised,certified,paid};
  });
  return {revised,certified,paid,months,due:certified-(paid-otherCash)-offsets};
}

export function indexPending(e:unknown){
  const error=e as {status?:number;body?:{error?:string}}|null;
  return error?.status===409&&error.body?.error==="preparing";
}

export async function whenIndexed<T>(read:()=>Promise<T>,signal:AbortSignal,pause:(ms:number)=>Promise<void>){
  for(let attempt=1;;attempt++){
    signal.throwIfAborted();
    try{return await read();}
    catch(e){
      if(!indexPending(e)||attempt>=45)throw e;
      await pause(Math.min(5000,attempt*1000));
    }
  }
}
