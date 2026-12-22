import {roundDong} from "@sitekeep/shared";
import type {WorkSheet} from "xlsx";
import type {CostKind,EstimateGroup,EstimateWork,InputPrice} from "@sitekeep/shared";
import {calculateEstimate,uuid,zero} from "./calculate";

const ref=(s:WorkSheet,key:string,n:string,col:string)=>{
  const f=s[key]?.f?.replace(/['$]/g,"") ?? "";
  const match=f.match(new RegExp("^"+n+"!"+col+"(\\d+)$","i"));
  return match ? Number(match[1]) : 0;
};
const text=(s:WorkSheet,k:string)=>String(s[k]?.v ?? "").trim();
const number=(s:WorkSheet,k:string)=>{
  const c=s[k];
  if(c?.t!=="n" || !Number.isFinite(c.v))throw new Error("Thiếu giá trị số ở "+k+". Hãy tính lại và lưu tệp Excel.");
  return Number(c.v);
};
const matches=(a:number,b:number)=>Math.abs(a-b)<Math.max(.000001,Math.abs(a)*1e-10);

// Traverse only recognized cross-sheet references. Never evaluate user workbook expressions.
// Every imported unit rate and section total must reconcile with the source before linking.
export async function readEstimate(file:File,prices:InputPrice[],versionId:string){
  const x=await import("xlsx");
  const names=["Giá tổng hợp","Đơn giá chi tiết","THKP hạng mục","HSXL"];
  const book=x.read(await file.arrayBuffer(),{type:"array",sheets:names,sheetRows:30001,cellHTML:false});
  const [q,d,h,r]=names.map(k=>book.Sheets[k]);
  if(!q || !d || !h || !r) return null;
  const linked=text(q,"M4")==="Đơn giá thiết bị";
  const resources=new Map(prices.filter(p=>p.sheet==="Giá tháng").map(p=>[p.row,p]));
  if(!resources.size)return null;
  const groups:EstimateGroup[]=[],works:EstimateWork[]=[];
  let first=6;
  const end=Math.min(30000,x.utils.decode_range(h["!ref"] ?? "A1").e.r+1);
  for(let i=0;i+23<=end;i+=25){
    const last=ref(h,"H"+(i+9),"Giá tổng hợp","I");
    if(!last || last<=first || last>30000) throw new Error("Không xác định được phạm vi hạng mục tại THKP hạng mục, dòng "+(i+9)+".");
    const rate=(n:number)=>Number((100*number(r,"D"+(i/25*19+n))).toFixed(10));
    const g:EstimateGroup={id:uuid(),versionId,name:text(h,"A"+(i+4)).replace(/^.*?:\s*/,"")||"HM "+(groups.length+1),
      other:rate(13),overhead:rate(14),profit:rate(16),vat:rate(17),temporary:rate(18),reference:number(h,"H"+(i+23))};
    groups.push(g);
    for(let j=first;j<last;j++){
      if(q["A"+j]?.t!=="n" || q["A"+j].v<=0 || !q["D"+j]?.v)continue;
      const w:EstimateWork={id:uuid(),group:g.id,name:text(q,"C"+j),code:text(q,"B"+j),unit:text(q,"D"+j),
        row:j,quantity:number(q,"E"+j),extra:zero(),parts:[]};
      const components:[string,CostKind][]=[["F","material"],["G","labor"],["H","machine"]];
      if(linked)components.push(["M","equipment"]);
      for(const [col,kind] of components){
        const header=ref(q,col+j,"Đơn giá chi tiết","H");
        if(!header){
          if(number(q,col+j)!==0)throw new Error("Cần đối chiếu đơn giá trực tiếp tại Giá tổng hợp "+col+j+".");
          continue;
        }
        for(let k=header+1;k<=Math.min(header+501,30000);k++){
          const inputRow=ref(d,"B"+k,"Giá tháng","B");
          if(text(d,"D"+k)==="%" && (!linked || (!inputRow && !text(d,"B"+k)))){w.extra[kind]+=number(d,"E"+k);continue;}
          if(!inputRow)break;
          const p=resources.get(inputRow);
          if(!p || (linked && p.kind!==kind) || p.price===null || !matches(p.price+p.freight,number(d,"F"+k)))
            throw new Error("Đơn giá chi tiết dòng "+k+" cần đối chiếu giá hiện trường và cước vận chuyển.");
          w.parts.push({input:p.id,usage:number(d,"E"+k),factor:number(d,"G"+k)});
        }
      }
      works.push(w);
    }
    first=last+1;
  }
  if(!groups.length || !works.length)return null;
  const report=calculateEstimate({prices,groups,works});
  for(const line of report.works){
    if(line.amount===null || !matches(line.amount,number(q,"L"+line.work.row)))
      throw new Error("Chưa khớp thành tiền tại Giá tổng hợp dòng "+line.work.row+". Chỉ nhập bảng giá để kiểm tra.");
  }
  for(const [idx,section] of report.groups.entries()){
    if(section.direct===null || section.amount===null || !matches(section.direct,number(h,"H"+(idx*25+7))) ||
      roundDong(section.amount)!==section.group.reference)throw new Error("Chưa khớp tổng chi phí hạng mục "+(idx+1)+".");
  }
  return {groups,works};
}
