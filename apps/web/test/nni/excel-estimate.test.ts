import {expect,it} from "vitest";
import {machineAmount,type EstimateData,type InputPrice} from "@sitekeep/shared";
import {read} from "xlsx";
import JSZip from "jszip";
import {calculateEstimate} from "../../src/features/estimate/calculate";
import {estimateExcel} from "../../src/features/estimate/excel-estimate";
import {readQuotation} from "../../src/features/estimate/import-quote";
import {attachShifts} from "../../src/features/estimate/machine-import";
import {readEstimate} from "../../src/features/estimate/template";

function fixture():EstimateData {
  const price:InputPrice={id:"p",code:"0001",name:'=HYPERLINK("x") & <tấm>',unit:"m²",price:123.456,
    freight:0,kind:"material",supplier:"Nhà A",date:"",source:"manual",sheet:"",row:0,versionId:null,note:""};
  const group={id:"a",name:"Phần A",overhead:5,other:2,profit:1,vat:10,temporary:0.5,reference:null,versionId:null};
  const work={id:"w1",group:"a",code:"C1",name:"Lắp tấm",unit:"m²",quantity:1.01,row:0,
    parts:[{input:"p",usage:2,factor:1.2},{input:"q",usage:1,factor:1}],extra:{material:2,equipment:5,labor:0,machine:0}};
  return {prices:[price,{...price,id:"q",kind:"equipment",name:"Thiết bị",price:23.7}],
    groups:[group,{...group,id:"b",name:"Phần B"}],works:[work,{...work,id:"w2",group:"b"}]};
}
it("links all sections to editable inputs and retains precise cached costs, duplicate codes and literal text",async()=>{
  const data=fixture(),report=calculateEstimate(data);
  const bytes=await estimateExcel(data),book=read(bytes),s=book.Sheets;
  expect(book.SheetNames[0]).toBe("TH chi phí XD");
  const xml=await JSZip.loadAsync(bytes);
  expect(await xml.file("xl/workbook.xml")?.async("string")).toContain('fullCalcOnLoad="1"');
  expect(s["Giá tháng"].C6.v).toBe(data.prices[0].name);
  expect(s["Giá tháng"].C6.f).toBeUndefined();
  expect(s["Giá tháng"].B6.v).toBe("0001");
  expect(s["Đơn giá chi tiết"].B7.f).toBe("'Giá tháng'!B6");
  expect(s["Giá tổng hợp"].M6.f).toContain("Đơn giá chi tiết");
  expect(s["Giá tổng hợp"].L6.v).toBeCloseTo(report.works[0].amount!,9);
  expect(s["Tổng hợp VT"].E6.v).toBeCloseTo(report.consumption.get("p")!,9);
  expect(s["Tổng hợp VT"].E7.v).toBeCloseTo(report.consumption.get("q")!,9);
  expect(s["THKP hạng mục"].H23.v).toBe(Math.round(report.groups[0].amount!));
  expect(s["TH chi phí XD"].H8.f).toContain("ROUND");
  expect(s["TH chi phí XD"].H8.v).toBe(report.total);
  const file=new File([new Uint8Array(bytes)],"test.xlsx"),quotes=await readQuotation(file);
  const prices:InputPrice[]=quotes.rows.map((p,i)=>({...data.prices[i],...p,id:String(i)}));
  expect(prices.map(p=>p.kind)).toEqual(["material","equipment"]);
  const parsed=await readEstimate(file,prices,"test");
  expect(parsed?.works[0].extra).toEqual(data.works[0].extra);
  expect(calculateEstimate({prices,...parsed!}).total).toBe(report.total);
});
it("keeps true zeros, freight and incomplete inputs distinct",async()=>{
  const data=fixture();
  data.prices[0].freight=5;
  data.prices[0].price=0;
  data.works[0].quantity=0;
  data.works[1].quantity=null;
  const s=read(await estimateExcel(data)).Sheets;
  expect(s["Giá tháng"].G6.v).toBe(5);
  expect(s["Giá tổng hợp"].L6.v).toBe(0);
  expect(s["Giá tổng hợp"].L8.v).toBe("");
  expect(s["TH chi phí XD"].H8.v).toBe("");
  data.prices[0].price=null;
  expect(read(await estimateExcel(data)).Sheets["Giá tháng"].G6.v).toBe("");
});

it("rounds once after all sections, even when each section rounds down",async()=>{
  const data=fixture();
  data.prices[0].price=0.4;
  data.groups=data.groups.map(g=>({...g,other:0,overhead:0,temporary:0,vat:0,profit:0}));
  data.works=data.works.map(w=>({...w,quantity:1,parts:[{input:"p",usage:1,factor:1}],extra:{...w.extra,material:0}}));
  const s=read(await estimateExcel(data)).Sheets;
  expect(s["THKP hạng mục"].H23.v).toBe(0);
  expect(s["THKP hạng mục"].H48.v).toBe(0);
  expect(s["TH chi phí XD"].H8.v).toBe(1);
});

it("relinks shifts and reimports distinct freight, supplier and date without including private project fields",async()=>{
  const data=fixture();
  const m={cost:180000000,shifts:250,salvageThreshold:10000000,salvage:10,depreciation:5,repair:2,
    other:1,fuel:"Dầu",fuelUnit:"lít",usage:8.2,fuelPrice:20000,factor:1.01,operators:1,wage:450000};
  const price=machineAmount(m);
  data.prices[0]={...data.prices[0],kind:"machine",name:"Máy bơm",unit:"ca",machine:m,price,freight:1334.5,
    versionId:"private-version",supplier:"Nhà cung cấp A",date:"2025-03-01",note:"Đã đối chiếu"};
  data.prices[1].unit="%";
  const bytes=await estimateExcel(data);
  const zip=await JSZip.loadAsync(bytes);
  expect((await zip.file("xl/worksheets/sheet7.xml")!.async("string"))).not.toContain("private-version");
  expect(zip.file(/externalLinks/)).toHaveLength(0);
  const s=read(bytes).Sheets;
  expect(s["Giá tháng"].F6.f).toBe("'Máy'!K6");
  expect(s["Máy"].K6.f).toContain("ROUND");
  expect(s["Máy"].K6.v).toBe(price);
  const file=new File([new Uint8Array(bytes)],"fixture.xlsx");
  const parsed=await readQuotation(file);
  const prices:InputPrice[]=parsed.rows.map((item,i)=>({supplier:"",date:"",freight:0,...item,
    source:"quote",versionId:"v",id:String(i)}));
  const modified={...prices[0],price:price!+1};
  await attachShifts(file,[modified]);
  expect(modified.machine).toBeUndefined();
  expect(modified.price).toBe(price!+1);
  await attachShifts(file,prices);
  expect(prices[0]).toMatchObject({machine:m,price,freight:1334.5,supplier:"Nhà cung cấp A",
    date:"2025-03-01",note:"Đã đối chiếu"});
  const imported=await readEstimate(file,prices,"v");
  expect(imported?.works[0].parts).toHaveLength(2);
  expect(calculateEstimate({prices,...imported!}).total).toBe(calculateEstimate(data).total);
});
