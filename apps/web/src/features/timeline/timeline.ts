import {addDays,daysBetween,elapsedShare,type BoqSide,type TimelineTask as Task} from "@sitekeep/shared";
import type {FourDStatus} from "@sitekeephq/bim-viewer";

export type {Task};
export type ElementRef={guid:string; name:string|null; ifcClass:string; storey:string|null};
export type Plan={revision:number; admin:boolean; tasks:Task[]; asOf:string|null; elements:ElementRef[]};
export const maxRows=2000;
export const codeKey=(code:string)=>code.trim().normalize("NFC").toLowerCase();
export const validDate=(s:string)=>/^(19|20|21)\d{2}-\d\d-\d\d$/.test(s) && addDays(s,0)===s;
export function taskIssue(t:Task,asOf:string) {
  if (!t.code.trim() || t.code.length>80 || !t.name.trim() || t.name.length>250) return "badTask";
  if (!validDate(t.start) || !validDate(t.finish) || t.finish<t.start) return "badPlan";
  if ((t.actualStart && (!validDate(t.actualStart) || t.actualStart>asOf)) ||
    (t.actualFinish && (!validDate(t.actualFinish) || !t.actualStart || t.actualFinish<t.actualStart || t.actualFinish>asOf))) return "badActual";
  if (!Number.isFinite(t.progress) || t.progress<0 || t.progress>100 || (t.actualFinish && t.progress!==100)) return "badProgress";
  return null;
}

export function validate(tasks:Task[],asOf:string,available?:Set<string>) {
  if (!validDate(asOf)) return {issue:"badDate" as const,code:""};
  if (tasks.length>maxRows) return {issue:"limit" as const,code:""};
  const codes=new Set<string>(),guids=new Set<string>();
  for (const task of tasks) {
    const {code}=task;
    const normal=codeKey(code);
    const issue=taskIssue(task,asOf);
    if (issue) return {issue,code} as const;
    if (codes.has(normal)) return {issue:"duplicate" as const,code};
    codes.add(normal);
    for (const guid of task.guids) {
      if (available && !available.has(guid)) return {issue:"unknown" as const,code};
      if (guids.has(guid)) return {issue:"assigned" as const,code};
      guids.add(guid);
    }
    if (guids.size>100000) return {issue:"limit" as const,code};
  }
  return null;
}

export function extent(tasks:Task[],asOf:string) {
  let start=asOf,finish=asOf;
  for (const t of tasks) {
    if (t.start<start) start=t.start;
    if (t.actualStart && t.actualStart<start) start=t.actualStart;
    if (t.finish>finish) finish=t.finish;
  }
  return {start,finish,span:daysBetween(start,finish)+1};
}

function earned(t:Task,day:string,asOf:string) {
  // A percentage with no start date is known only on the reporting date.
  return t.progress/100*(t.actualStart ? elapsedShare(t.actualStart,t.actualFinish ?? asOf,day) : Number(day>=asOf));
}

export function statusAt(t:Task,day:string,asOf:string,mode:"actual"|"planned"):FourDStatus {
  if (mode==="planned") return day<t.start ? "not_started" : day<t.finish ? "in_progress" : "complete";
  const date=day>asOf ? asOf : day;
  const actual=earned(t,date,asOf);
  if (actual>=1) return "complete";
  if (actual+1e-8<elapsedShare(t.start,t.finish,date)) return "late";
  return actual>0 || (t.actualStart && t.actualStart<=date) ? "in_progress" : "not_started";
}

export function groupsAt(tasks:Task[],day:string,asOf:string,mode:"actual"|"planned") {
  const result:Record<FourDStatus,string[]>={not_started:[],in_progress:[],complete:[],late:[]};
  for (const task of tasks) {
    const arr=result[statusAt(task,day,asOf,mode)];
    for (const guid of task.guids) arr.push(guid);
  }
  return result;
}

// Preserve the exact rounded BOQ line amount when distributing it across elements.
// Assign any remaining dong to the largest fractional shares, breaking ties by GUID.
export function allocate(side:BoqSide) {
  if (side.total===null || side.incomplete) return null;
  const groups=new Map<string,{guid:string;q:bigint}[]>();
  for (const e of side.elements) {
    if (e.issue || !e.code || e.quantity===null) return null;
    const rows=groups.get(e.code) ?? [];
    const q=BigInt(Math.round(e.quantity*1e6));
    rows.push({guid:e.guid,q});
    groups.set(e.code,rows);
  }
  const amounts=new Map<string,number>();
  for (const line of side.lines) {
    const rows=groups.get(line.code);
    if (!rows?.length || line.amount===null) return null;
    const sum=rows.reduce((s,r)=>s+r.q,0n);
    if (!sum && line.amount!==0) return null;
    let left=line.amount;
    const parts=rows.map(({guid,q})=>{
      const value=BigInt(line.amount!)*q;
      const amount=Number(value/(sum || 1n));
      left-=amount;
      return {guid,amount,fraction:value%(sum || 1n)};
    });
    parts.sort((a,b)=>a.fraction===b.fraction ? (a.guid<b.guid ? -1 : 1) : a.fraction>b.fraction ? -1 : 1);
    parts.forEach(({guid,amount},i)=>amounts.set(guid,amount+Number(i<left)));
  }
  return amounts.size===side.elements.length ? amounts : null;
}

export function cashflow(tasks:Task[],asOf:string,side:BoqSide) {
  if (side.total===null || validate(tasks,asOf)) return null;
  const amounts=allocate(side);
  if (!amounts) return null;
  const items=tasks.map(task=>({task,amount:task.guids.reduce((s,g)=>s+(amounts.get(g) ?? 0),0)}));
  if (tasks.some(t=>t.guids.some(g=>!amounts.has(g)))) return null;
  const scheduled=items.reduce((s,it)=>s+it.amount,0);
  const {start,finish,span}=extent(tasks,asOf);
  function point(date:string) {
    let planned=0,actual=0;
    for (const {task:t,amount} of items) {
      planned+=amount*elapsedShare(t.start,t.finish,date);
      actual+=amount*earned(t,date,asOf);
    }
    return {date,planned:Math.round(planned),earned:date>asOf ? null : Math.round(actual)};
  }
  const dates=new Set([addDays(start,-1),asOf,finish]);
  const step=Math.max(1,Math.ceil(span/64));
  for (let n=0;n<span;n+=step) dates.add(addDays(start,n));
  const points=[...dates].sort().map(point);
  return {scheduled,unscheduled:side.total-scheduled,points,atDate:point(asOf)};
}
