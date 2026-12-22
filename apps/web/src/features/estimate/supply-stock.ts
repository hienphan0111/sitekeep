import {norm} from "./calculate";
import {addFieldQuantity,type SupplyTotals,type SupplyEntry,type SupplyLink,type SupplyPayload} from "@sitekeep/shared";
import type {ElementRef} from "../timeline/timeline";

export const stockKinds=["receipt","issue","count"] as const;
export type StockKind=typeof stockKinds[number];
export type Movement=Extract<SupplyEntry,{kind:StockKind}>;
export type StockDraft={date:string;code:string;note:string;quantity:string;orderId:string;warehouse:string;
  storey:string;zone:string;versionId:string;guid:string};

export function stockQuantity(raw:string,kind:StockKind){
  const text=raw.trim().replace(",",".");
  if(!/^\d+(?:\.\d{1,6})?$/.test(text))return null;
  const n=Number(text);
  if(n>1e12||(!n&&kind!=="count"))return null;
  // Large numbers can silently lose fractional units in a JS number.
  const canonical=text.replace(/^0+(?=\d)/,"").replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"");
  return String(n)===canonical?n:null;
}

export function stockPayload(kind:StockKind,d:StockDraft):Extract<SupplyPayload,{kind:StockKind}>|null{
  const quantity=stockQuantity(d.quantity,kind);
  const code=d.code.trim(),warehouse=d.warehouse.trim(),note=d.note.trim();
  if(quantity===null||!code||!warehouse||!d.orderId||!d.date)return null;
  const common={code,quantity,warehouse,note,date:d.date,orderId:d.orderId};
  if(kind!=="issue")return {...common,kind};
  const storey=d.storey.trim(),zone=d.zone.trim();
  if(!storey||!zone||!!d.guid!==!!d.versionId)return null;
  const link=d.versionId?{versionId:d.versionId,guid:d.guid}:null;
  return {...common,kind,storey,zone,link};
}

export const stockSearch=(s:string)=>s.trim().toLowerCase().normalize("NFD")
  .replace(/\p{M}/gu,"").replace(/đ/g,"d").replace(/\s+/g," ");

export const fullGuid=(s:string)=>/^[0-3][0-9A-Za-z_$]{21}$/.test(s.trim());

export function stockElements(elements:ElementRef[],search:string,selected:string){
  const exact=fullGuid(search),q=stockSearch(search),options:ElementRef[]=[];
  let limited=false;
  for(const e of elements){
    if(exact?search.trim()!==e.guid:q&&!stockSearch([e.guid,e.name,e.ifcClass,e.storey].join(" ")).includes(q))continue;
    if(options.length>=100){limited=true;break;}
    options.push(e);
  }
  if(selected&&!options.some(e=>e.guid===selected)){
    const current=elements.find(e=>e.guid===selected);
    if(current)options.unshift(current);
  }
  return {options,limited};
}

export function stockViewer(pid:string,link:SupplyLink){
  return "/projects/"+pid+"/viewer?"+new URLSearchParams({v:link.versionId,select:link.guid});
}

const eligible=(kind:StockKind,stock:number)=>kind!=="issue"||stock>0;
export function eligibleOrders(totals:SupplyTotals,kind:StockKind,existing?:string){
  const stocked=new Set(totals.stocks.filter(r=>eligible(kind,r.stock)).map(r=>r.order.id));
  return totals.orders.filter(r=>r.order.id===existing||(kind==="receipt"?r.remaining>0:stocked.has(r.order.id)));
}

export function warehouseChoices(totals:SupplyTotals,kind:StockKind,orderId:string,existing?:string){
  return totals.stocks.filter(r=>r.order.id===orderId&&(eligible(kind,r.stock)||r.warehouse===existing))
    .map(r=>r.warehouse);
}

// Accent folding belongs to search only. Preserve distinct warehouse names and IFC GUID case.
type Issue=Extract<Movement,{kind:"issue"}>;
export function destinations(entries:Movement[]){
  const rows=new Map<string,{movement:Issue;count:number;quantity:number}>();
  for(const e of entries){
    if(e.kind!=="issue"||e.status!=="approved")continue;
    const key=JSON.stringify([e.orderId,norm(e.warehouse),norm(e.storey),norm(e.zone),e.link?.versionId,e.link?.guid]);
    const row=rows.get(key)??{movement:e,count:0,quantity:0};
    row.count++;
    row.quantity=addFieldQuantity(row.quantity,e.quantity);
    rows.set(key,row);
  }
  return [...rows.values()];
}

export function warehouseNames(labels:string[]){
  const names=new Map<string,string>();
  for(const label of labels)if(!names.has(norm(label)))names.set(norm(label),label);
  return [...names.values()];
}
