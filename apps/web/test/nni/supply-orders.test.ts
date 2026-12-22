import {expect,it} from "vitest";
import type {BoqReport,InputPrice,SupplyOrder} from "@sitekeep/shared";
import {purchaseNumber,quantityText,sourceFrom,offerTerms,offerKey} from "../../src/features/estimate/supply-orders-form";

it("accepts positive whole or decimal quantities and prevents ambiguous grouped input",()=>{
  expect(purchaseNumber("1,25")).toBe(1.25);
  expect(purchaseNumber(" 0.000001 ")).toBe(0.000001);
  expect(purchaseNumber("00005,50")).toBe(5.5);
  for(const invalid of ["","0","-1","1 200","10.000,50","1e2","10.1234567","1,2,3","0x10","Infinity","100000000000.000001"]){
    expect(purchaseNumber(invalid)).toBeNull();
  }
});
it("offers up to six places without exposing floating point tails or inventing an unknown amount",()=>{
  expect(quantityText(0.1+0.2)).toBe("0.3");
  expect(quantityText(0.015000001)).toBe("0.015");
  expect(quantityText(0.000001)).toBe("0.000001");
  expect(quantityText(0.0000001)).toBe("");
  expect(quantityText(null)).toBe("");
  expect(quantityText(Infinity)).toBe("");
});

const report={to:{id:"version"},revision:2,after:{lines:[{code:"W",quantity:10.02},{code:"Q",quantity:null}]}} as BoqReport;
it("requires a freshly selected measured BOQ line from the current model and stores the source quantity",()=>{
  expect(sourceFrom(report,"version","W","0,125")).toEqual({versionId:"version",code:"W",quantity:10.02,usage:0.125,revision:2});
  expect(sourceFrom(report,"other","W","1")).toBeNull();
  expect(sourceFrom(report,"version","Q","1")).toBeNull();
  expect(sourceFrom(report,"version","W","0")).toBeNull();
  expect(sourceFrom(undefined,"version","W","2")).toBeNull();
});

const offer={id:"offer",supplier:"Supplier",price:1.254678901,freight:1.3} as InputPrice;
const manual={supplier:" Manual ",price:"2,5",freight:"0"};
it("never silently replaces an old or missing quote with a manual price or a newly changed quote",()=>{
  expect(offerTerms("offer",[offer],manual)).toEqual({offerId:"offer",supplier:"Supplier",price:1.254678901,freight:1.3});
  expect(offerTerms("missing",[offer],manual)).toBeNull();
  expect(offerTerms("",[offer],manual)).toBeNull();
  const saved={...offer,offerId:"offer",snapshot:{offer}} as SupplyOrder;
  expect(offerKey(saved,[offer])).toBe("offer");
  expect(offerKey(saved,[{...offer,price:22}])).toBe("");
  expect(offerKey(saved,[{...offer,versionId:"updated"}])).toBe("");
  expect(offerKey(saved,[])).toBe("");
});
it("requires explicit manual entry and a supplier for an unlisted offer",()=>{
  expect(offerTerms("manual",[offer],manual)).toEqual({offerId:null,supplier:"Manual",price:2.5,freight:0});
  expect(offerTerms("manual",[],{...manual,supplier:" "})).toBeNull();
  expect(offerTerms("manual",[],{...manual,price:"0"})).toBeNull();
  expect(offerTerms("manual",[],{...manual,freight:"-20"})).toBeNull();
});
