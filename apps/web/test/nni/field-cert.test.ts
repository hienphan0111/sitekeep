import {expect,it} from "vitest";
import type {FieldEntry} from "@sitekeep/shared";
import {financeBalances} from "@sitekeep/shared";
import {certificateDates,periodQuantities} from "../../src/features/estimate/field-cert";

const cert:FieldEntry={id:"one",kind:"certificate",status:"approved",start:"2028-01-01",end:"2028-02-29",
  date:"2028-03-02",title:"First",code:"A",value:100,note:"",author:"Admin",updatedAt:"",quantities:[],
  decidedAt:null,decidedBy:null,reason:""};
const pay:FieldEntry={id:"pay",kind:"payment",status:"approved",certificateId:"one",amount:60,value:60,
  date:"2028-04-02",title:"First",code:"B",note:"",author:"Admin",updatedAt:"",
  decidedAt:null,decidedBy:null,reason:""};

it("only deducts confirmed receipts against their own approved certificate",()=>{
  const other={...cert,id:"two",value:110};
  const entries:FieldEntry[]=[cert,other,{...cert,id:"three",status:"draft"},pay,
    {...pay,id:"step",amount:20,value:20},{...pay,id:"skip",status:"rejected"},{...pay,id:"pending",status:"draft"}];
  expect(financeBalances({entries})).toMatchObject([{certificate:cert,paid:80,due:20},{certificate:other,paid:0,due:110}]);
});

it("defaults to the next available period across leap days and respects the document date",()=>{
  const change:FieldEntry={...cert,kind:"variation",date:"2028-03-05",changes:[],additions:[]};
  expect(certificateDates([pay,change,cert,{...cert,end:"2028-03-31",status:"draft"}],"2028-01-01","2028-03-01"))
    .toEqual({start:"2028-03-01",end:"2028-03-01",date:"2028-03-05"});
  expect(certificateDates([],"2029-01-01","2028-12-31"))
    .toEqual({start:"2029-01-01",end:"2029-01-01",date:"2029-01-01"});
});

it("parses decimal commas and dots, preserves line identity and never discards invalid hidden quantities",()=>{
  expect(periodQuantities({A:"0,125",B:"0",C:" ",D:"1.000005"}))
    .toEqual([{id:"A",quantity:0.125},{id:"D",quantity:1.000005}]);
  for(const raw of ["-1","NaN","1,0.0","1 000","0.0000001","1e5","1.","1000000000001"]){
    expect(periodQuantities({A:"12",B:raw})).toBeNull();
  }
});

it("allows a high precision amount only when it matches that line's exact remaining quantity",()=>{
  const left=new Map([["a",1e-7],["b",0.333333333]]);
  expect(periodQuantities({a:"1e-7",b:"0.333333333"},left)).toEqual([{id:"a",quantity:1e-7},{id:"b",quantity:0.333333333}]);
  expect(periodQuantities({b:"1e-7"},left)).toBeNull();
});
