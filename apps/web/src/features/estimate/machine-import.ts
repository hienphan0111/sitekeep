import {machineAmount,type InputPrice,type MachineShift} from "@sitekeep/shared";
import type {WorkSheet} from "xlsx";

function numeric(sheet:WorkSheet|undefined,key:string){
  const value=sheet?.[key]?.v;
  return typeof value==="number" ? value : Number.NaN;
}
function text(sheet:WorkSheet,key:string){return String(sheet[key]?.v??"").trim();}

function readRow(sheet:WorkSheet,inputs:WorkSheet|undefined,r:number,priceRow:number):MachineShift|null{
  const n=(c:string)=>numeric(sheet,c+r);
  if(text(sheet,"F4")==="Ca/năm" && text(sheet,"G4")==="Ngưỡng thu hồi"){
    return {cost:n("E"),shifts:n("F"),salvageThreshold:n("G"),salvage:n("H"),depreciation:n("I"),repair:n("J"),
      other:n("L"),fuel:text(sheet,"M"+r),fuelUnit:text(sheet,"N"+r),usage:n("O"),fuelPrice:n("P"),factor:n("Q"),operators:n("R"),wage:n("S")};
  }
  // Only follow a reciprocal reference to this price. Never evaluate a workbook formula.
  if(sheet["B"+r]?.f?.replaceAll("$","")!=="'Giá tháng'!B"+priceRow)return null;
  const m={cost:n("E"),shifts:n("F"),salvageThreshold:numeric(inputs,"D35")*1e6,salvage:numeric(inputs,"D36")*100,
    depreciation:NaN,repair:NaN,other:NaN,fuel:"",fuelUnit:"",usage:0,fuelPrice:0,factor:1,operators:0,wage:0};
  let labor=false;
  for(let i=r+1;i<=r+32 && !sheet["B"+i]?.f && !text(sheet,"B"+i);i++){
    const label=text(sheet,"C"+i);
    if(!label.startsWith("-"))continue;
    const field=label.slice(1).trim(),g=numeric(sheet,"G"+i);
    switch(field.toLowerCase()){
      case "khấu hao": m.depreciation=g*100;break;
      case "sửa chữa": m.repair=g*100;break;
      case "chi phí khác": m.other=g*100;break;
      case "nhân công vận hành":case "lái xe":
        if(labor)return null;
        labor=true;m.operators=g;m.wage=numeric(sheet,"K"+i);break;
      default:
        if(m.fuel || !field)return null;
        m.fuel=field;m.fuelUnit=text(sheet,"D"+i);m.usage=g;
        m.fuelPrice=numeric(sheet,"H"+i);m.factor=numeric(sheet,"I"+i);
    }
  }
  return m;
}

export async function attachShifts(file:File,prices:InputPrice[]){
  const candidates=prices.filter(p=>p.sheet==="Giá tháng"&&p.kind==="machine"&&p.unit.toLowerCase()==="ca"&&p.price!==null);
  if(!candidates.length)return;
  const {read}=await import("xlsx");
  const sheets=read(await file.arrayBuffer(),{type:"array",sheets:["Giá tháng","Máy","Đầu vào"],sheetRows:30001,cellHTML:false}).Sheets;
  const sheet=sheets["Máy"];
  if(!sheet)return;
  for(const p of candidates){
    const ref=sheets["Giá tháng"]?.["F"+p.row]?.f?.replaceAll("$","").match(/^(?:Máy|'Máy')!K(\d{1,5})$/i);
    if(!ref || numeric(sheet,"K"+ref[1])!==p.price)continue;
    const m=readRow(sheet,sheets["Đầu vào"],Number(ref[1]),p.row);
    if(m&&m.fuel.length<=150&&m.fuelUnit.length<=50&&Math.max(m.depreciation,m.repair,m.other)<=1000&&machineAmount(m)===p.price)p.machine=m;
  }
}
