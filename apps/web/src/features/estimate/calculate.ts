import {roundDong,calculateEstimate} from "@sitekeep/shared";
export {calculateEstimate};
import {tr} from "./labels";
import type {CostKind,InputPrice} from "@sitekeep/shared";

export const kinds:CostKind[]=["material","equipment","labor","machine"];
export const typeNames={
  get material(){return tr("material");},get equipment(){return tr("equipment");},
  get labor(){return tr("labor");},get machine(){return tr("machine");},
};
export const zero=()=>({material:0,equipment:0,labor:0,machine:0});
export const value=(n:number|null|undefined)=>n==null ? "—" : n.toLocaleString("vi-VN",{maximumFractionDigits:6});
export const money=(n:number|null|undefined)=>n==null ? "—" : roundDong(n).toLocaleString("vi-VN");
export const uuid=()=>crypto.randomUUID();
export const priceName=(p:InputPrice)=>[p.code,p.name,p.unit,p.supplier,p.date].filter(Boolean).join(" · ");
export const norm=(s:string)=>s.trim().toLowerCase().normalize("NFC").replace(/\s+/g," ");
export const sameUnit=(a:string,b:string)=>norm(a).replace(/²/g,"2").replace(/³/g,"3")===norm(b).replace(/²/g,"2").replace(/³/g,"3");
export type Calculated=ReturnType<typeof calculateEstimate>;
