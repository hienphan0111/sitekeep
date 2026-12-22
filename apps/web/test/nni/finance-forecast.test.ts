import {describe,expect,it} from "vitest";
import {fieldFinance,type ExecutionView,type BoqSide} from "@sitekeep/shared";
import type {Plan} from "../../src/features/timeline/timeline";
import {forecast,forecastBasis} from "../../src/features/estimate/finance-forecast";

const first={code:"A",name:"Floor",start:"2028-02-01",finish:"2028-02-29",progress:50,
  guids:["a"],actualStart:null,actualFinish:null};
const second={...first,code:"B",guids:["b"],start:"2028-02-21",finish:"2028-02-27",progress:0};
const plan:Plan={revision:1,admin:false,asOf:"2028-02-27",tasks:[first,second,{...first,code:"C",progress:100,guids:["c"]}],
  elements:["a","b","c","d"].map(guid=>({guid,ifcClass:"IfcSlab",storey:null,name:null}))};
const side={total:1000,lines:[{code:"X",amount:1000}],
  elements:["a","b","c","d"].map((guid,i)=>({guid,code:"X",quantity:[4,2,5,1][i]}))} as BoqSide;
const balances={revised:1600,certified:400,due:120,retained:40,outstandingAdvance:300};

describe("4D cash forecast",()=>{
  it("allocates contract value, excludes completed tasks and separates overdue and unlinked BOQ from payment months",()=>{
    const boq={...side,total:1200,lines:[{...side.lines[0],amount:1200}]};
    const data=forecast(forecastBasis(plan,boq,"boq"),{...balances,revised:1400},1)!;
    expect(data).toMatchObject({
      months:[{month:"2028-02",gross:200,recovery:60,net:140,cumulative:140},
        {month:"2028-03",gross:200,recovery:60,net:140,cumulative:280}],
      overdue:{gross:400,recovery:120,net:280},unknown:{gross:200,recovery:60,net:140},
      scheduled:280,undated:580,total:860,excess:0
    });
  });
  it("requires explicit progress-only choice if the BOQ is inaccessible, incomplete or an open task has no link",()=>{
    const noLink={...plan,tasks:[{...first,guids:[]},second]};
    for(const basis of [forecastBasis(plan,null,"boq"),forecastBasis(plan,{...side,total:null},"boq"),
      forecastBasis(noLink,side,"boq")]){
      expect(basis.issue).toBeTruthy();
      expect(forecast(basis,balances,0)).toMatchObject({months:[],unknown:{gross:1200},total:1060});
    }
    expect(forecast(forecastBasis(noLink,null,"equal"),balances,0)).toMatchObject({
      months:[{month:"2028-02",gross:400,net:300}],overdue:{gross:800},unknown:{gross:0}
    });
  });
  it("does not create cash dates from stale, empty or entirely complete plans, even in progress-only mode",()=>{
    for(const change of [{tasks:[first,first]},{asOf:null},{tasks:[]},{tasks:[{...first,progress:100}]},{elements:[]}]){
      const basis=forecastBasis({...plan,...change},side,"equal");
      expect(basis.issue).toBeTruthy();
      expect(forecast(basis,balances,30)).toMatchObject({scheduled:0,undated:1060,total:1060});
    }
  });
  it("separates advance surplus as credit and never makes negative monthly payments",()=>{
    const basis=forecastBasis(plan,null,"equal");
    expect(forecast(basis,{...balances,outstandingAdvance:1500},30)).toMatchObject({
      scheduled:0,overdue:{net:0},unknown:{net:0},excess:300,total:-140,undated:-140
    });
    expect(forecast(basis,{...balances,revised:400},30)).toMatchObject({months:[],excess:300,total:-140});
    for(const days of [-1,1.5,366,NaN])expect(forecast(basis,balances,days)).toBeNull();
  });
  it("keeps exact integer totals over year boundaries, payment lag and partial progress",()=>{
    const basis=forecastBasis({...plan,tasks:[{...first,start:"2028-12-26",finish:"2031-04-10",progress:14.8}]} ,null,"equal");
    for(const amount of [2,13,101,1_000_000_000_017,Number.MAX_SAFE_INTEGER]){
      const outstandingAdvance=Math.ceil(amount/3);
      const data=forecast(basis,{revised:amount,certified:0,due:0,retained:0,outstandingAdvance},6)!;
      expect(data.months[0].month).toBe("2029-01");
      expect(data.months.at(-1)?.month).toBe("2031-04");
      expect(data.months.every(m=>m.net>=0&&m.recovery>=0&&m.gross===m.net+m.recovery)).toBe(true);
      expect(data.months.reduce((sum,m)=>sum+m.gross,0)).toBe(amount);
      expect(data.months.reduce((sum,m)=>sum+m.recovery,0)).toBe(outstandingAdvance);
      expect(data.months.at(-1)?.cumulative).toBe(amount-outstandingAdvance);
    }
  });
});

it("reconciles current 5D cash after approved recoveries, refunds, releases, deductions and tax",()=>{
  const view={revised:3000,certified:1400,paid:400,finance:[
    {kind:"advance",status:"approved",amount:800},
    {kind:"request",status:"approved",recovery:180,retention:115,deduction:40,tax:65},
    {kind:"refund",status:"approved",amount:120},
    {kind:"release",status:"approved",amount:85},
    {kind:"request",status:"draft",recovery:200,retention:45,deduction:55,tax:0},
    {kind:"advance",status:"rejected",amount:700},
  ]} as ExecutionView;
  const totals=fieldFinance(view);
  expect(totals).toMatchObject({due:600,outstandingAdvance:500,retained:30,cashPaid:1165});
  for(const mode of ["boq","equal"] as const){
    const result=forecast(forecastBasis(plan,side,mode),{...view,...totals},10)!;
    expect(result.total).toBe(view.revised-totals.cashPaid-totals.deductions-totals.tax);
    expect(result.total).toBe(result.scheduled+result.undated);
  }
});

it("splits overlapping activities by actual calendar length and skips empty months",()=>{
  const mixed={...plan,tasks:[
    {...first,progress:0,start:"2028-02-28",finish:"2028-03-01"},
    {...second,start:"2028-03-01",finish:"2028-03-30"},
    {...first,code:"C",guids:["c"],start:"2028-12-31",finish:"2028-12-31"}
  ]};
  const result=forecast(forecastBasis(mixed,null,"equal"),{...balances,revised:1900},0)!;
  expect(result.months).toEqual([
    {month:"2028-02",gross:400,recovery:80,net:320,cumulative:320},
    {month:"2028-03",gross:800,recovery:160,net:640,cumulative:960},
    {month:"2028-12",gross:300,recovery:60,net:240,cumulative:1200}
  ]);
});

it("rejects unallocatable BOQ element links, missing unit values and stale mappings",()=>{
  const empty=forecastBasis(plan,{...side,lines:[{...side.lines[0],amount:0}],total:0},"boq");
  expect(empty.issue).toBe("noLink");
  const missing=forecastBasis(plan,{...side,elements:side.elements.slice(1)},"boq");
  expect(missing.issue).toBe("noBoq");
  for(const wrong of [0,5000]){
    const stale=forecastBasis(plan,{...side,total:wrong},"boq");
    expect(stale.issue).toBe("noBoq");
  }
  const unavailable=forecastBasis(plan,{...side,lines:[{...side.lines[0],amount:null}]},"boq");
  expect(unavailable.issue).toBe("noBoq");
});
