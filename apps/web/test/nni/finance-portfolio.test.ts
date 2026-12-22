import {describe,expect,it} from "vitest";
import type {PortfolioRow} from "@sitekeep/shared";
import {filterContracts,portfolio,portfolioIssues} from "../../src/features/estimate/finance-portfolio";
import {portfolioReport} from "../../src/features/estimate/finance-portfolio-report";
import {sheetFor} from "../../src/features/nni/report";
import vi from "../../src/i18n/locales/vi/coordination.json";
import {read} from "xlsx";

const base:PortfolioRow={
  id:"a",number:1,title:"Điện nhẹ",party:"Công ty Á",date:"2026-12-01",parentId:"tender-a",
  bookRevision:3,revision:2,original:100,revised:120,certified:80,paid:12,budget:100,
  advances:30,refunds:5,recovered:10,outstandingAdvance:15,retention:4,released:1,
  retained:3,deductions:1,tax:2,cashPaid:38,due:51,
};
const second:PortfolioRow={...base,id:"b",number:2,title:"Kết cấu",party:"CÔNG  TY Á ",parentId:"tender-b",
  revised:100,budget:150};
const alternative:PortfolioRow={...base,id:"c",number:3,party:"Công ty A",budget:null,revised:90};
const missing:PortfolioRow={...base,id:"d",number:4,party:"   ",parentId:null,budget:0};
const rows=[base,second,alternative,missing];

describe("Project finance",()=>{
  it("never includes unselected alternatives, unknown ids or repeated selections",()=>{
    expect(portfolio(rows,new Set()).selected).toHaveLength(0);
    const p=portfolio(rows,new Set(["b","a","unknown","a"]));
    expect(p.selected).toEqual([base,second]);
    expect(p.total).toMatchObject({original:200,revised:220,budget:250,certified:160,paid:24,due:102,
      advances:60,refunds:10,recovered:20,outstandingAdvance:30,retention:8,released:2,
      retained:6,deductions:2,tax:4,cashPaid:76});
    expect(p.parties).toHaveLength(1);
    expect(p.parties[0]).toMatchObject({name:base.party,count:2,revised:220});
    expect(p.warnings).toMatchObject({overBudget:1,sameTender:0});
  });
  it("keeps incomplete budgets and unnamed contractors visible and never treats a zero budget as absent",()=>{
    const p=portfolio(rows,new Set(["a","c","d"]));
    expect(p.total.budget).toBeNull();
    expect(p.warnings).toMatchObject({missingBudget:1,missingParty:1,sameTender:2,overBudget:2});
    expect(p.parties).toHaveLength(3);
    expect(p.parties.find(g=>g.name===alternative.party)?.budget).toBeNull();
    expect(p.parties.find(g=>!g.name)?.budget).toBe(0);
    expect(portfolioIssues(missing,p.sharedTenders)).toEqual(expect.arrayContaining(["missingParty","overBudget"]));
    expect(portfolioIssues(alternative,p.sharedTenders)).toEqual(expect.arrayContaining(["missingBudget","sameTender"]));
  });
  it("does not infer duplicate sources from absent tender ids or equal estimate revisions",()=>{
    const p=portfolio([missing,{...missing,id:"e"}],new Set(["d","e"]));
    expect(p.warnings.sameTender).toBe(0);
    expect(p.total.budget).toBe(0);
  });
  it("filters the contract list independently of the totals, including Vietnamese search without accents",()=>{
    const selected=new Set(["a","b"]);
    const visible=filterContracts(rows,selected,{query:"dien nhe",party:"công ty á"});
    expect(visible).toEqual([base]);
    expect(filterContracts(rows,selected,{query:"#3"})).toEqual([alternative]);
    expect(filterContracts(rows,selected,{party:""})).toEqual([missing]);
    expect(filterContracts(rows,selected,{query:"  ket   cau  ",selectedOnly:true})).toEqual([second]);
    expect(filterContracts(rows,selected,{selectedOnly:true})).toEqual([base,second]);
    expect(portfolio(rows,selected).total.revised).toBe(220);
  });
  it("blocks misleading totals and exports if any aggregate exceeds exact VND integer precision",()=>{
    const p=portfolio([{...base,budget:Number.MAX_SAFE_INTEGER},second,alternative],new Set(["a","b","c"]));
    expect(p.unsafe).toBe(true);
    expect(portfolioReport(p,k=>k)).toBeNull();
    expect(portfolioReport(portfolio(rows,new Set()),k=>k)).toBeNull();
    const q=portfolio([{...base,cashPaid:Number.MAX_SAFE_INTEGER},alternative],new Set(["a","c"]));
    expect(q.unsafe).toBe(true);
  });
  it("exports exactly the selected contracts, their group totals and warnings with numeric VND cells",()=>{
    const p=portfolio(rows,new Set(["a","c"]));
    const report=portfolioReport(p,k=>k)!;
    expect(report.rows).toEqual(expect.arrayContaining([["cashPaid",76,""],["due",102,""],["budget","—",""]]));
    const contracts=report.sections.find(s=>s.title==="contracts")!;
    expect(contracts.rows.map(row=>row[0])).toEqual(["#1","#3"]);
    expect(contracts.rows[0]).toContain(120);
    expect(report.sections.find(s=>s.title==="byParty")?.rows).toHaveLength(2);
    const flags=report.sections.find(s=>s.title==="sources")!;
    expect(flags.rows[0].join(" ")).toContain("sameTender");
    expect(flags.rows[1].join(" ")).toContain("missingBudget");
    for(const sheet of [report,...report.sections]){
      expect(new Set(sheet.headers).size).toBe(sheet.headers.length);
      expect(sheet.rows.every(row=>row.length===sheet.headers.length)).toBe(true);
    }
  });
  it("round trips the six Vietnamese sheets and includes warnings beside the totals on the opening sheet",async()=>{
    const labels=vi.financePortfolio;
    const p=portfolio([{...base,title:"=1+1"},second,alternative],new Set(["a","c"]));
    const report=portfolioReport(p,k=>labels[k])!;
    const bytes=await sheetFor(report.title,"DEMO",report.headers,report.rows,report.sections);
    const book=read(bytes);
    expect(book.SheetNames).toHaveLength(6);
    const contracts=book.Sheets[labels.contracts];
    expect(contracts.B4).toMatchObject({v:"=1+1",t:"s"});
    expect(contracts.F4).toMatchObject({v:120,t:"n"});
    expect(contracts.A5.v).toBe("#3");
    expect(contracts.A6).toBeUndefined();
    expect(report.headers).toEqual([labels.metric,labels.amount,labels.count]);
    expect(report.rows).toContainEqual([labels.sameTender,"",2]);
    expect(report.rows).toContainEqual([labels.missingBudget,"",1]);
    expect(report.printRows).toContainEqual([labels.sameTender,"","2"]);
  });
});
