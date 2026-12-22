import {addDays,daysBetween,type BoqSide} from "@sitekeep/shared";
import {allocate,validate,type Plan} from "../timeline/timeline";

export type BasisMode="boq"|"equal";
type Issue="noPlan"|"stale"|"finished"|"noBoq"|"noLink";
type Span={start:string;finish:string;weight:number};
type Basis={issue:Issue|null;spans:Span[];overdue:number;unknown:number;open:number;late:number};
type Balances={revised:number;certified:number;due:number;retained:number;outstandingAdvance:number};

export function forecastBasis(plan:Plan,side:BoqSide|null,mode:BasisMode):Basis{
  const {asOf,tasks,elements}=plan;
  const unavailable=(issue:Issue):Basis=>({issue,spans:[],overdue:0,unknown:1,open:0,late:0});
  if(!tasks.length||!asOf)return unavailable("noPlan");
  if(validate(tasks,asOf,new Set(elements.map(e=>e.guid))))return unavailable("stale");
  const open=tasks.filter(task=>task.progress<100).length;
  if(!open)return unavailable("finished");
  const amounts=mode==="boq"&&side?allocate(side):null;
  let unknown=0;
  if(mode==="boq"){
    if(!amounts)return unavailable("noBoq");
    for(const value of amounts.values())unknown+=value;
    if(unknown!==side?.total)return unavailable("noBoq");
  }
  const spans:Span[]=[];
  let overdue=0,late=0;
  for(const task of tasks){
    let amount=1;
    if(amounts){
      amount=0;
      for(const guid of task.guids){
        const price=amounts.get(guid);
        if(price===undefined)return unavailable("noBoq");
        amount+=price;
      }
      unknown-=amount;
    }
    if(task.progress===100)continue;
    if(!amount)return unavailable("noLink");
    const weight=amount*((100-task.progress)/100);
    if(task.finish<=asOf){
      overdue+=weight;
      late++;
    }else spans.push({start:task.start>asOf?task.start:addDays(asOf,1),finish:task.finish,weight});
  }
  if(unknown<0)return unavailable("noBoq");
  return {issue:null,spans,overdue,unknown,open,late};
}

// Cache month boundaries across overlapping activities, so work scales with months instead of days.
function monthlyWeights(spans:Span[],lag:number){
  const origin="1900-01-01";
  const buckets=new Map<string,{next:string;end:number;weight:number}>();
  for(const span of spans){
    let day=daysBetween(origin,span.start)+lag;
    const stop=daysBetween(origin,span.finish)+lag+1;
    const perDay=span.weight/(stop-day);
    let month=addDays(span.start,lag).slice(0,7);
    while(day<stop){
      let bucket=buckets.get(month);
      if(!bucket){
        const next=addDays(month+"-01",32).slice(0,7);
        bucket={next,end:daysBetween(origin,next+"-01"),weight:0};
        buckets.set(month,bucket);
      }
      const end=Math.min(stop,bucket.end);
      bucket.weight+=(end-day)*perDay;
      day=end;
      month=bucket.next;
    }
  }
  return [...buckets.keys()].sort().map(month=>[month,buckets.get(month)!.weight] as const);
}

export const maxLag=365;

export function forecast(basis:Basis,balances:Balances,lag:number){
  if(!Number.isInteger(lag)||lag<0||lag>maxLag)return null;
  const {due,retained,outstandingAdvance}=balances;
  const gross=balances.revised-balances.certified;
  const recovery=Math.min(outstandingAdvance,gross);
  const excess=outstandingAdvance-recovery;
  const weights=gross?monthlyWeights(basis.spans,lag):[];
  const totalWeight=weights.reduce((n,[,w])=>n+w,0)+basis.overdue+basis.unknown;
  let weight=0,allocated=0,recovered=0;
  // Round cumulative values so that every dong is counted once, even for long schedules.
  // Applying the recovery to the allocated gross prevents negative monthly net values.
  function part(w:number){
    weight+=w;
    const amount=weight>=totalWeight?gross:Math.round(gross*(weight/totalWeight));
    const offset=Number((BigInt(amount)*BigInt(recovery)+BigInt(gross)/2n)/BigInt(gross||1));
    const row={gross:amount-allocated,recovery:offset-recovered,net:amount-allocated-(offset-recovered)};
    allocated=amount;
    recovered=offset;
    return row;
  }
  const months=weights.map(([month,w])=>{
    const row=part(w);
    return {month,...row,cumulative:allocated-recovered};
  });
  const scheduled=allocated-recovered;
  const overdue=part(basis.overdue),unknown=part(basis.unknown);
  const undated=overdue.net+unknown.net+due+retained-excess;
  return {months,gross,recovery,overdue,unknown,scheduled,undated,total:scheduled+undated,excess};
}
