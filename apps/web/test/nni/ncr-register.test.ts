import {expect,it} from "vitest";
import type {SiteNcr} from "@sitekeep/shared";
import {filterNcr,ncrActions,bindInspection} from "../../src/features/site-quality/ncr-register";

const base:SiteNcr={
  id:"one",kind:"ncr",code:"NC-01",title:"Thiếu thép",note:"Sửa theo bản vẽ",location:"Tầng 2",date:"2027-03-01",
  priority:"high",assigneeId:"a",due:"2027-03-05",inspectionId:"ir",status:"open",
  author:"An",authorId:"a",updatedAt:"2027-03-02T05:00:00Z",history:[],
  evidence:{photos:[],link:{versionId:"v",guid:"1AaBbCcDDeEfFgGhiIjJKk",task:"CV-11",revision:2}}
};
const list:SiteNcr[]=[base,{...base,id:"two",code:"NC-02",title:"Lỗi gạch",priority:"critical",assigneeId:"b",status:"closed",
  evidence:{photos:[],link:null},inspectionId:null}];
const search=(query:string,filters:Parameters<typeof filterNcr>[1]={})=>
  filterNcr(list,{...filters,query},new Map([["a","Đặng  Thủy"]]),new Map([["ir","IR-12"]]),"2027-03-06");
it("finds names and locations with accents folded and combines filters",()=>{
  expect(search("dang thuy")).toEqual([base]);
  expect(search("tang 2",{priority:"high",assigneeId:"a",status:"open"})).toEqual([base]);
  expect(search("tang 2",{priority:"critical",assigneeId:"a"})).toEqual([]);
  expect(search("IR-12")).toEqual([base]);
  expect(search("cv-11")).toEqual([base]);
});
it("keeps exact IFC element GUIDs case sensitive",()=>{
  expect(search("1AaBbCcDDeEfFgGhiIjJKk")).toEqual([base]);
  expect(search("1aabbccddeeffgghiijjkk")).toEqual([]);
});
it("ignores closed and not yet overdue records when filtering late work",()=>{
  expect(search("",{late:true})).toEqual([base]);
  expect(filterNcr(list,{late:true},new Map(),new Map(),"2027-03-05")).toEqual([]);
});
it("does not count drafts as late or prematurely exempt unverified fixes",()=>{
  expect(filterNcr([{...base,status:"draft"},{...base,status:"remedied"}],{late:true},new Map(),new Map(),"2027-03-06")
    .map(e=>e.status)).toEqual(["remedied"]);
});
it("scopes action controls by role and life cycle",()=>{
  const staff={userId:"a",admin:false,editor:true};
  const admin={...staff,admin:true};
  const outsider={userId:"b",admin:false,editor:false};
  expect(ncrActions({...base,status:"draft"},staff)).toEqual(["edit","submit"]);
  expect(ncrActions({...base,status:"draft"},outsider)).toEqual([]);
  expect(ncrActions(base,{...staff,editor:false})).toEqual([]);
  expect(ncrActions(base,staff)).toEqual(["remedy"]);
  expect(ncrActions(base,{...outsider,admin:true})).toEqual(["remedy"]);
  expect(ncrActions(base,outsider)).toEqual([]);
  expect(ncrActions({...base,status:"remedied"},staff)).toEqual([]);
  expect(ncrActions({...base,status:"remedied"},admin)).toEqual(["close","reopen"]);
  expect(ncrActions({...base,status:"closed"},admin)).toEqual(["reopen"]);
});
it("prefills the linked inspection position without copying the inspector's photos",()=>{
  const p={id:"ir",location:"Tầng 3",evidence:{link:base.evidence.link,photos:["inspection"]}};
  const draft={...base,location:"Tầng 1",evidence:{link:null,photos:["own"]}};
  const linked=bindInspection(draft,p);
  expect(linked).toMatchObject({inspectionId:"ir",location:"Tầng 3",evidence:{link:p.evidence.link,photos:["own"]}});
  expect(bindInspection(linked,undefined)).toMatchObject({inspectionId:null,location:"Tầng 3",evidence:{link:p.evidence.link,photos:["own"]}});
});
