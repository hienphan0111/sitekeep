import { expect,it } from "vitest";
import type { DesignChangeSummary } from "@sitekeep/shared";
import { isLate, needsMyReview, checkState, inRegister } from "../../src/features/coordination/change-register";

const record={title:"Tường ngăn cháy",number:8,dueDate:"2027-04-03",status:"review",step:1,
  owner:{id:"a",name:"Huy",company:"Đơn vị thiết kế"},creator:{id:"b",name:"Vân",company:null},
  approvers:[{id:"a",name:"Huy",company:null},{id:"c",name:"Thảo",company:null}],
  currentVersion:5,verifiedVersion:4,matched:true} as DesignChangeSummary;
it("only the active level appears in each reviewer's inbox",()=>{
  expect(needsMyReview(record,"a")).toBe(false);
  expect(needsMyReview(record,"c")).toBe(true);
  expect(needsMyReview({...record,status:"approved"},"c")).toBe(false);
});
it("distinguishes an expired check from the history of a closed request",()=>{
  expect(checkState({...record,status:"approved"})).toBe("outdated");
  expect(checkState({...record,status:"closed"})).toBe("matched");
  expect(checkState({...record,verifiedVersion:null})).toBe("notChecked");
});
it("only flags live work after the due date",()=>{
  expect(isLate(record,"2027-04-03")).toBe(false);
  expect(isLate(record,"2027-04-04")).toBe(true);
  expect(isLate({...record,status:"rejected"},"2027-04-04")).toBe(false);
});
it("finds the exact record code, involved companies and subsequent approvers",()=>{
  expect(inRegister(record,"DCR-8")).toBe(true);
  expect(inRegister(record,"đơn vị")).toBe(true);
  expect(inRegister(record,"THẢO")).toBe(true);
  expect(inRegister(record,"absent")).toBe(false);
});
