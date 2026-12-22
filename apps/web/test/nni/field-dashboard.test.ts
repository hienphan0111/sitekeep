import {describe,it,expect} from "vitest";
import type {BoqSide,ExecutionView,FieldEntry} from "@sitekeep/shared";
import type {Plan} from "../../src/features/timeline/timeline";
import {budgetStatus,contractHistory,planStatus} from "../../src/features/estimate/field-dashboard";

describe("IFC progress against versioned schedule",()=>{
  const first={code:"A",name:"Footing",start:"2026-02-01",finish:"2026-02-10",actualStart:"2026-02-02",
    actualFinish:null,progress:40,guids:["a"]};
  const plan:Plan={revision:2,asOf:"2026-02-05",tasks:[first,{...first,code:"B",guids:["b"],progress:100}],
    admin:true,elements:["a","b","c"].map(guid=>({guid,ifcClass:"IfcSlab",name:null,storey:null}))};
  const boq={total:1400,lines:[{code:"X",amount:1400}],
    elements:["a","b","c"].map((guid,i)=>({guid,code:"X",quantity:[10,2,2][i]}))} as BoqSide;

  it("separates linked progress values from unscheduled BOQ",()=>{
    expect(planStatus(plan,boq)).toMatchObject({asOf:plan.asOf,done:1,late:1,total:2,linked:2,
      valuation:{scheduled:1200,unscheduled:200,planned:600,earned:600}});
  });
  it("still reports task progress when BOQ rates cannot be read or the BOQ is incomplete",()=>{
    expect(planStatus(plan,null)).toMatchObject({done:1,late:1,valuation:null});
    expect(planStatus(plan,{...boq,total:null})).toMatchObject({done:1,late:1,valuation:null});
    expect(planStatus({...plan,tasks:[{...first,guids:[]}]},boq)?.valuation).toBeNull();
  });
  it("does not show a zero progress comparison for empty, stale or invalid schedules",()=>{
    expect(planStatus({...plan,asOf:null},boq)).toBeNull();
    expect(planStatus({...plan,tasks:[]},boq)).toBeNull();
    expect(planStatus({...plan,elements:[]},boq)).toBeNull();
    expect(planStatus({...plan,tasks:[first,first]},boq)).toBeNull();
  });
});

describe("contract movements by document date",()=>{
  const entry=(kind:FieldEntry["kind"],date:string,value:number|null,status:FieldEntry["status"]="approved")=>
    ({kind,date,value,amount:kind==="payment"?250:undefined,status}) as FieldEntry;
  const data={contract:{total:1000,content:{date:"2026-01-05"}},entries:[
    entry("payment","2026-03-08",null),
    entry("certificate","2026-03-07",200),
    entry("certificate","2026-01-31",100),
    entry("variation","2026-03-01",-50),
    entry("variation","2026-01-30",300),
    entry("variation","2026-01-29",800,"rejected"),
    entry("certificate","2026-02-01",300,"draft"),
    entry("payment","2026-01-31",0,"draft"),
  ]} as ExecutionView;
  it("includes only approved movements and preserves signed changes and cumulative amounts",()=>{
    expect(contractHistory(data)?.months).toEqual([
      {month:"2026-01",change:300,claim:100,payment:0,revised:1300,certified:100,paid:0},
      {month:"2026-03",change:-50,claim:200,payment:250,revised:1250,certified:300,paid:250},
    ]);
  });
  it("includes same-day documents and omits later changes on the selected schedule date",()=>{
    expect(contractHistory(data,"2026-03-07")).toMatchObject({revised:1250,certified:300,paid:0});
    expect(contractHistory(data,"2026-01-05")).toMatchObject({revised:1000,certified:0,paid:0,months:[]});
    expect(contractHistory(data,"2026-01-04")).toBeNull();
  });
  it("counts cash, offsets and releases exactly once at the selected cutoff",()=>{
    const finance=[
      {kind:"advance",date:"2026-01-31",amount:150,status:"approved"},
      {kind:"request",date:"2026-03-07",retention:5,tax:4,recovery:30,deduction:1,status:"approved"},
      {kind:"refund",date:"2026-03-08",amount:50,status:"approved"},
      {kind:"release",date:"2026-03-09",amount:5,status:"approved"},
      {kind:"release",date:"2026-03-09",amount:5,status:"rejected"},
    ] as ExecutionView["finance"];
    expect(contractHistory({...data,finance},"2026-01-31")).toMatchObject({paid:150,due:100});
    expect(contractHistory({...data,finance},"2026-03-07")).toMatchObject({paid:150,due:260});
    expect(contractHistory({...data,finance})).toMatchObject({paid:355,due:10});
  });
  it("keeps a zero budget distinct from a missing one and avoids unbounded ratios",()=>{
    expect(budgetStatus(null,200)).toBeNull();
    expect(budgetStatus(0,200)).toEqual({balance:-200,ratio:null});
    expect(budgetStatus(1000,1200)).toEqual({balance:-200,ratio:1.2});
    expect(budgetStatus(1000,0)).toEqual({balance:1000,ratio:0});
  });
});

it("retries only a pending model index and stops when switching IFC versions",async()=>{
  const {whenIndexed}=await import("../../src/features/estimate/field-dashboard");
  const ac=new AbortController();
  let reads=0,delays=0;
  const later=async()=>{delays++;};
  const pending={status:409,body:{error:"preparing"}};
  const read=async()=>{if(++reads===1)throw pending;return "ready";};
  await expect(whenIndexed(read,ac.signal,later)).resolves.toBe("ready");
  expect(delays).toBe(1);
  const denied={status:403};
  await expect(whenIndexed(async()=>{throw denied;},ac.signal,later)).rejects.toBe(denied);
  const conflict={status:409,body:{error:"conflict"}};
  await expect(whenIndexed(async()=>{throw conflict;},ac.signal,later)).rejects.toBe(conflict);
  expect(delays).toBe(1);
  await expect(whenIndexed(async()=>{throw pending;},ac.signal,async()=>ac.abort())).rejects.toBeDefined();
});
