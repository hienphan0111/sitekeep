import {expect,it} from "vitest";
import type {SiteInspection,SitePlan} from "@sitekeep/shared";
import {inspectionDraft,inspectionMatches,planChecks,inspectionHistory} from "../../src/features/site-quality/inspection-form";

it("finds inspection records by Vietnamese terms, reference and work location",()=>{
  expect(inspectionMatches("  DA   nghiem thu ",["Đá nghiệm thu","IR-02","Tầng 1"])).toBe(true);
  expect(inspectionMatches("ir-02",["Đá nghiệm thu","IR-02","Tầng 1"])).toBe(true);
  expect(inspectionMatches("tang 2",["Đá nghiệm thu","IR-02","Tầng 1"])).toBe(false);
  expect(inspectionMatches("",[])).toBe(true);
});
const plan={kind:"itp",id:"itp",criteria:["Steel","Grade"],status:"approved",date:"2026-01-01"} as SitePlan;
const failed={label:"Steel",result:"fail",note:"Wrong type"} as const;

it("creates pending checks in ITP order and resets them on a change of plan",()=>{
  const draft=inspectionDraft("mir",plan);
  expect(draft).toMatchObject({planId:"itp",receiptId:null,batch:"",checks:[
    {label:"Steel",result:"pending",note:""},{label:"Grade",result:"pending",note:""}]});
  expect(planChecks({...plan,id:"changed",criteria:["Grade","Steel"]})).toEqual([
    {label:"Grade",result:"pending",note:""},{label:"Steel",result:"pending",note:""}]);
});

it("saves only editable fields, leaving the previous record and history untouched",()=>{
  const original={...inspectionDraft("ir",plan),id:"ir",status:"returned",history:[],checks:[failed]} as SiteInspection;
  const data=inspectionDraft("ir",plan,original);
  expect(data).not.toHaveProperty("id");
  expect(data).not.toHaveProperty("status");
  expect(data).not.toHaveProperty("history");
  expect(data).toMatchObject({checks:[failed]});
});

it("retains earlier failed checks and review notes when the current result changes",()=>{
  const when={at:"2026-04-02T12:30:00Z",userId:"u",by:"A",photos:[]};
  const history=inspectionHistory([
    {...when,action:"submit",checks:[failed],note:""},
    {...when,action:"return",note:"Check grade"},
    {...when,action:"submit",checks:[{label:"Steel",result:"pass",note:"OK"}],note:""}
  ],String);
  expect(history.map(row=>row.slice(1))).toEqual([
    ["A","submit",""],["1. Steel","fail","Wrong type"],["A","return","Check grade"],
    ["A","submit",""],["1. Steel","pass","OK"]
  ]);
});
