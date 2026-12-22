import {expect,it} from "vitest";
import type {FinancePayload} from "@sitekeep/shared";
import {financeDraft,financePayload,financeFloor,financeChoices} from "../../src/features/estimate/finance-register-form";

const meta={code:"TU-01",title:"Payment",date:"2029-04-07",note:"Statement"};
const request:FinancePayload={...meta,kind:"request",owner:"Client",contractNo:"A",packageName:"B",invoice:"C",
  certificateId:"cert",attachments:"D",recovery:10,retention:20,deduction:30,tax:40,vat:0,variationValue:null};

it("opens the saved fields for each kind and strips unrelated fields on save",()=>{
  const examples:FinancePayload[]=[request,{...meta,kind:"advance",amount:110},
    {...meta,kind:"refund",amount:50},{...meta,kind:"release",requestId:"pay",amount:12}];
  for(const item of examples){
    const draft=financeDraft("2030-01-02",item);
    expect(financePayload(item.kind,{...draft,code:" TU-01 ",title:"  Payment  "})).toEqual(item);
  }
});

it("distinguishes omitted included VAT from an explicit zero and defaults empty deductions to zero",()=>{
  const blank={...financeDraft(meta.date),...meta,owner:" Client ",contractNo:" A ",packageName:" B ",certificateId:"cert"};
  expect(financePayload("request",blank)).toEqual({...request,invoice:"",attachments:"",vat:null,
    recovery:0,retention:0,deduction:0,tax:0});
  expect(financePayload("request",{...blank,vat:"0"})).toMatchObject({vat:0});
});

it("never silently rounds, drops or coerces invalid amount text",()=>{
  const draft=financeDraft(meta.date,request);
  for(const raw of ["1e3","-1","0.8","1,000","1.000","9007199254740992","12z"]){
    expect(financePayload("request",{...draft,vat:raw})).toBeNull();
    expect(financePayload("request",{...draft,recovery:raw})).toBeNull();
    expect(financePayload("advance",{...draft,amount:raw})).toBeNull();
  }
  for(const raw of ["","0","  "])expect(financePayload("refund",{...draft,amount:raw})).toBeNull();
});

it("uses the latest approved field or finance date, never a pending decision",()=>{
  const entries=[{date:"2029-04-10",status:"approved"},{date:"2030-01-01",status:"rejected"}] as const;
  const finance=[{date:"2029-04-15",status:"approved"},{date:"2031-02-03",status:"draft"}] as const;
  expect(financeFloor(meta.date,entries,finance)).toBe("2029-04-15");
  expect(financeFloor(meta.date,entries)).toBe("2029-04-10");
  expect(financeFloor(meta.date,[])).toBe(meta.date);
});

it("offers unpaid certificates once and releases only open retentions, keeping stale draft links visible",()=>{
  const balances=[
    {certificate:{id:"paid"},due:0,retained:0},
    {certificate:{id:"open"},due:2,retained:0},
    {certificate:{id:"asked"},request:{id:"pending"},due:5,retained:3},
    {certificate:{id:"closed"},request:{id:"done"},due:0,retained:0}
  ];
  expect(financeChoices(balances,"request")).toEqual([balances[1]]);
  expect(financeChoices(balances,"request","asked")).toEqual([balances[1],balances[2]]);
  expect(financeChoices(balances,"release")).toEqual([balances[2]]);
  expect(financeChoices(balances,"release","done")).toEqual([balances[2],balances[3]]);
});

it("keeps unitemized, zero and positive variation values distinct on a request",()=>{
  const draft=financeDraft(meta.date,request);
  expect(financePayload("request",draft)).toMatchObject({variationValue:null});
  expect(financePayload("request",{...draft,variationValue:"0"})).toMatchObject({variationValue:0});
  const itemized={...request,variationValue:80};
  expect(financePayload("request",financeDraft(meta.date,itemized))).toEqual(itemized);
  expect(financePayload("request",{...draft,variationValue:"1.5"})).toBeNull();
  expect(financePayload("refund",{...draft,amount:"50",variationValue:"9"})).not.toHaveProperty("variationValue");
});
