import {expect,it} from "vitest";
import {read,utils} from "xlsx";
import type {SiteInspection,SitePlan,SiteView} from "@sitekeep/shared";
import {i18n,setLanguage} from "../../src/i18n";
import {sheetFor} from "../../src/features/nni/report";
import {inspectionReport} from "../../src/features/site-quality/inspection-report";

const common={title:"Thép",date:"2026-03-01",note:"",author:"A",authorId:"a",updatedAt:"2026-03-01T10:00:00Z",history:[]};
const plan:SitePlan={...common,kind:"itp",id:"p",code:"ITP-01",point:"hold",status:"approved",criteria:["Grade"],activity:"Steel",standard:"Standard"};
const mir:SiteInspection={...common,kind:"mir",id:"m",code:"MIR-01",location:"Tầng 2",planId:"p",status:"approved",
  material:"Flux",supplier:"M",batch:"Lot 01",receiptId:"receipt-private",
  checks:[{label:"Grade",result:"pass",note:"Current"}],
  evidence:{link:{versionId:"IFC-01",guid:"",task:"T4",revision:7},photos:["image-01"]},
  history:[{action:"submit",note:"Submitted",userId:"u",at:common.updatedAt,by:"A",photos:[],
    checks:[{label:"Grade",result:"fail",note:"Wrong grade"}]}]};
const view:SiteView={userId:"u",members:[],costAccess:false,admin:false,editor:false,revision:1,editors:[],entries:[plan,mir]};

it.each(["vi","en","tr"])("exports a traceable workbook with current and former results in %s",async lang=>{
  await setLanguage(lang,{persist:false});
  const label=(key:string)=>i18n.t("siteInspection."+key,{ns:"coordination"});
  const report=inspectionReport({entry:mir,plan,tools:{view,status:String}},label);
  const bytes=await sheetFor(report.title,"TEST",report.headers,report.rows,report.sections());
  const book=read(bytes,{type:"array"});
  expect(book.SheetNames).toHaveLength(3);
  const [record,checks,history]=book.SheetNames.map(name=>utils.sheet_to_csv(book.Sheets[name]));
  for(const term of ["ITP-01","MIR-01",label("accepted"),"IFC-01","T4 · "+label("revision")+" 7","image-01","Lot 01"])expect(record).toContain(term);
  expect(record).not.toContain("receipt-private");
  expect(checks).toContain("1,Grade,"+label("pass")+",Current");
  expect(history).toContain("1. Grade,"+label("fail")+",Wrong grade");
});
it("includes receipt references only for users with access to cost data",()=>{
  const report=inspectionReport({entry:mir,plan,tools:{view:{...view,costAccess:true},status:String}},String);
  expect(report.rows).toContainEqual(["receipt","receipt-private"]);
});
