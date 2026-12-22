import type {PortfolioRow} from "@sitekeep/shared";
import {norm} from "./calculate";

// Names are entered as free text in the cost ledger. Ignore accents only for
// searching, since the difference can be significant in a contractor's name.
const searchKey=(s:string)=>norm(s).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");

export type PortfolioFilter={query?:string;party?:string;selectedOnly?:boolean};

export function filterContracts(rows:PortfolioRow[],chosen:ReadonlySet<string>,filter:PortfolioFilter){
  const query=searchKey(filter.query??"");
  return rows.filter(r=>
    (!filter.selectedOnly||chosen.has(r.id))&&
    (filter.party===undefined||norm(r.party)===filter.party)&&
    (!query||searchKey("#"+r.number+" "+r.title+" "+r.party).includes(query)));
}

export const measures=[
  "original","revised","certified","paid","advances","refunds","recovered","outstandingAdvance",
  "retention","released","retained","deductions","tax","cashPaid","due",
] as const;

function totals(rows:PortfolioRow[]){
  const result={} as Pick<PortfolioRow,typeof measures[number]>;
  for(const key of measures)result[key]=rows.reduce((sum,row)=>sum+row[key],0);
  let sum:number|null=0;
  for(const {budget} of rows){
    if(budget===null){sum=null;break;}
    sum+=budget;
  }
  return {...result,budget:sum};
}

function exact(values:ReturnType<typeof totals>){
  return (values.budget===null||Number.isSafeInteger(values.budget))&&
    measures.every(key=>Number.isSafeInteger(values[key]));
}

export const issues=["sameTender","missingParty","missingBudget","overBudget"] as const;
export function portfolioIssues(row:PortfolioRow,shared:ReadonlySet<string>){
  const flags={
    sameTender:row.parentId!==null&&shared.has(row.parentId),
    missingParty:!row.party.trim(),
    missingBudget:row.budget===null,
    overBudget:row.budget!==null&&row.revised>row.budget,
  };
  return issues.filter(key=>flags[key]);
}

export function portfolio(rows:PortfolioRow[],chosen:ReadonlySet<string>){
  const selected=rows.filter(row=>chosen.has(row.id));
  const groups=new Map<string,PortfolioRow[]>();
  const tenders=new Set<string>(),sharedTenders=new Set<string>();
  for(const row of selected){
    const party=norm(row.party);
    const group=groups.get(party);
    if(group)group.push(row);
    else groups.set(party,[row]);
    if(row.parentId!==null){
      if(tenders.has(row.parentId))sharedTenders.add(row.parentId);
      tenders.add(row.parentId);
    }
  }
  const warnings={sameTender:0,missingParty:0,missingBudget:0,overBudget:0};
  for(const row of selected){
    for(const issue of portfolioIssues(row,sharedTenders))warnings[issue]++;
  }
  const parties=Array.from(groups.values(),group=>({
    name:group[0].party.trim(),count:group.length,...totals(group),
  }));
  const total=totals(selected);
  const unsafe=!exact(total)||!parties.every(exact)||!selected.every(exact);
  return {selected,total,parties,warnings,sharedTenders,unsafe};
}

export type Portfolio=ReturnType<typeof portfolio>;
