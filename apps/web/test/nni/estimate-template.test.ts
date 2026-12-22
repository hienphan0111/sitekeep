import { describe,expect,it } from "vitest";
import { utils,write,type CellObject,type WorkSheet } from "xlsx";
import type { InputPrice } from "@sitekeep/shared";
import { readEstimate } from "../../src/features/estimate/template";
import { calculateEstimate } from "../../src/features/estimate/calculate";

const numeric=(v:number,f?:string):CellObject=>({t:"n",v,...f && {f}});
const text=(v:string,f?:string):CellObject=>({t:"s",v,...f && {f}});
const makePrice=(row:number,kind:InputPrice["kind"],price:number,freight=0):InputPrice=>({
  id:"input-"+row,kind,code:"DUP",name:"Input "+row,price,freight,unit:"u",
  row,sheet:"Giá tháng",versionId:"v",source:"quote",supplier:"",date:"",note:"",
});
const prices=[makePrice(6,"material",100,20),makePrice(7,"material",40),makePrice(8,"labor",200),makePrice(9,"machine",450)];
const firstReference=Math.round(980*1.12*1.05*1.08*1.01);

// No filesystem, spreadsheet evaluation or real supplier records. The formula targets and
// their cached values are deliberately separate so that each can be corrupted in isolation.
function fixture(update?:(work:WorkSheet,detail:WorkSheet,group:WorkSheet)=>void) {
  const work:WorkSheet={"!ref":"A1:L11"};
  const line=(row:number,amount:number,qty:number)=>Object.assign(work,{
    ["A"+row]:numeric(row-5),["B"+row]:text("X"+row),["C"+row]:text("Work "+row),["D"+row]:text("u"),
    ["E"+row]:numeric(qty),["F"+row]:numeric(0),["G"+row]:numeric(0),["H"+row]:numeric(0),["L"+row]:numeric(amount),
  });
  line(6,860,2);
  line(7,120,1);
  line(10,450,4);
  work.F6=numeric(330,"'Đơn giá chi tiết'!$H$5");
  work.G6=numeric(100,"'Đơn giá chi tiết'!H9");
  work.F7=numeric(120,"'Đơn giá chi tiết'!H12");
  work.H10=numeric(112.5,"'Đơn giá chi tiết'!H16");
  work.I8=numeric(980);
  work.I11=numeric(450);
  const detail:WorkSheet={"!ref":"A1:H17"};
  const input=(row:number,ref:number,price:number,usage:number,factor:number)=>Object.assign(detail,{
    ["B"+row]:text("DUP","'Giá tháng'!$B$"+ref),["D"+row]:text("u"),["F"+row]:numeric(price),
    ["E"+row]:numeric(usage),["G"+row]:numeric(factor),
  });
  input(6,6,120,2,1.25);
  detail.D7=text("%");detail.E7=numeric(10);
  input(10,8,200,.5,1);
  input(13,7,40,3,1);
  input(17,9,450,.25,1);
  const group:WorkSheet={"!ref":"A1:H48",
    A4:text("Hạng mục: A"),H7:numeric(980),H9:numeric(980,"'Giá tổng hợp'!$I$8"),H23:numeric(firstReference),
    A29:text("Hạng mục: B"),H32:numeric(450),H34:numeric(450,"'Giá tổng hợp'!I11"),H48:numeric(450)};
  const rates:WorkSheet={"!ref":"A1:D37"};
  for(const [n,p] of [[13,.02],[14,.10],[16,.05],[17,.08],[18,.01]]) {
    rates["D"+n]=numeric(p);
    rates["D"+(n+19)]=numeric(0);
  }
  update?.(work,detail,group);
  const b=utils.book_new();
  utils.book_append_sheet(b,work,"Giá tổng hợp");
  utils.book_append_sheet(b,detail,"Đơn giá chi tiết");
  utils.book_append_sheet(b,group,"THKP hạng mục");
  utils.book_append_sheet(b,rates,"HSXL");
  return new File([write(b,{bookType:"xlsx",type:"array"})],"fixture.xlsx");
}

describe("estimate template reconciliation",()=>{
  it("links multiple sections by source row despite identical input codes and applies both kinds of percentage",async()=>{
    const imported=await readEstimate(fixture(),prices,"v");
    expect(imported?.groups).toMatchObject([
      {name:"A",versionId:"v",reference:firstReference,overhead:10,other:2,profit:5,vat:8,temporary:1},
      {name:"B",versionId:"v",reference:450,overhead:0,other:0,profit:0,vat:0,temporary:0},
    ]);
    const {works,groups}=imported!;
    expect(works.map(w=>w.group)).toEqual([groups[0].id,groups[0].id,groups[1].id]);
    expect(works.map(w=>w.parts.map(p=>p.input))).toEqual([["input-6","input-8"],["input-7"],["input-9"]]);
    expect(works[0].extra.material).toBe(10);
    const report=calculateEstimate({works,groups,prices});
    expect(report.works.map(w=>w.amount)).toEqual([860,120,450]);
    expect(report.total).toBe(firstReference+450);
  });
  it("rejects a line with a mismatched cached amount",async()=>{
    await expect(readEstimate(fixture(w=>{w.L7=numeric(121);}),prices,"v")).rejects.toThrow("Giá tổng hợp dòng 7");
  });
  it("rejects a stale direct or final section amount even if all line amounts match",async()=>{
    for(const key of ["H32","H48"]) {
      await expect(readEstimate(fixture((_w,_d,g)=>{g[key]=numeric(449);}),prices,"v")).rejects.toThrow("hạng mục 2");
    }
  });
  it("rejects mismatched freight or a missing numeric cache instead of assuming zero",async()=>{
    await expect(readEstimate(fixture((_w,d)=>{d.F6=numeric(100);}),prices,"v")).rejects.toThrow("cước vận chuyển");
    await expect(readEstimate(fixture(w=>{delete w.E6;}),prices,"v")).rejects.toThrow("E6");
  });
  it("rejects unrecognized cross-sheet formulas in nonzero components",async()=>{
    await expect(readEstimate(fixture(w=>{w.F7=numeric(120,"SUM(B1:B7)");}),prices,"v")).rejects.toThrow("F7");
  });
});
