import type {EstimateData,InputPrice,PriceEvent} from "@sitekeep/shared";
import type {Quote} from "./Controls";
import {calculateEstimate,norm,sameUnit} from "./calculate";

export function canCompare(a:InputPrice,b:InputPrice){
  return a.kind===b.kind && !!a.unit.trim() && sameUnit(a.unit,b.unit);
}

export function exactMatch(a:InputPrice,b:InputPrice){
  return canCompare(a,b) && !!a.name.trim() && norm(a.code)===norm(b.code) && norm(a.name)===norm(b.name);
}

export const delivered=(p:InputPrice)=>p.price===null ? null : p.price+p.freight;
export function priceDifference(before:number|null,after:number|null){
  const delta=before===null || after===null ? null : after-before;
  return {delta,percent:before && delta!==null ? 100*delta/before : null};
}

export function previewSource(book:EstimateData,from:string,to:string,selected:ReadonlySet<string>){
  const base=book.prices.find(p=>p.id===from),target=book.prices.find(p=>p.id===to);
  if(!base || !target || target.price===null || from===to || !canCompare(base,target) || !selected.size)return null;
  let count=0;
  const works=book.works.map(w=>{
    if(!selected.has(w.id) || !w.parts.some(p=>p.input===from))return w;
    count++;
    return {...w,parts:w.parts.map(p=>p.input===from ? {...p,input:to} : p)};
  });
  if(count!==selected.size)return null;
  return {works,report:calculateEstimate({...book,works})};
}

const vietnamDay=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"});
export type Observation={
  price:InputPrice;revision?:number;removed?:number;current:boolean;
  date:string;upload:boolean;source:string;
};

// A removal closes the last observation. Its timestamp is never a quotation date.
export function observations(prices:InputPrice[],events:PriceEvent[],quotes:Quote[]){
  const files=new Map(quotes.map(q=>[q.versionId,q]));
  function row(price:InputPrice,revision?:number):Observation{
    const file=price.versionId ? files.get(price.versionId) : undefined;
    const time=file ? Date.parse(file.uploadedAt) : NaN;
    const upload=!price.date && Number.isFinite(time);
    const date=upload ? vietnamDay.format(time) : price.date;
    const source=price.supplier.trim() ? "supplier:"+norm(price.supplier) :
      file ? "file:"+file.fileId : price.source+":"+price.id;
    return {price,revision,current:false,date,upload,source};
  }
  const rows:Observation[]=[],last=new Map<string,Observation>();
  function record(r:Observation){
    rows.push(r);
    last.set(r.price.id,r);
    return r;
  }
  for(const e of [...events].sort((a,b)=>a.revision-b.revision)){
    const id=e.price.id;
    if(e.event==="removed"){
      const previous=last.get(id) ?? record(row(e.price));
      previous.removed=e.revision;
      last.delete(id);
    }else record(row(e.price,e.revision));
  }
  for(const price of prices){
    const previous=last.get(price.id);
    const match=previous && exactMatch(previous.price,price) &&
      previous.price.price===price.price && previous.price.freight===price.freight &&
      previous.price.date===price.date && previous.price.supplier===price.supplier &&
      previous.price.versionId===price.versionId;
    const r=match ? previous : record(row(price));
    r.price=price;
    r.current=true;
  }
  return rows.sort((a,b)=>b.date.localeCompare(a.date) || a.source.localeCompare(b.source) ||
    Number(b.current)-Number(a.current) || (b.revision??0)-(a.revision??0));
}

// Within a comparison all rows have one unit and category. Do not bridge gaps or
// choose one arbitrary quote when multiple prices share the last day of a month.
export function monthlyChanges(rows:Observation[]){
  const month=(r:Observation)=>Number(r.date.slice(0,4))*12+Number(r.date.slice(5,7));
  const key=(r:Observation,n:number)=>JSON.stringify([r.source,n,norm(r.price.code),norm(r.price.name)]);
  const latest=new Map<string,{row:Observation;total:number|null}>();
  for(const r of rows){
    if(!r.date)continue;
    const id=key(r,month(r)),prev=latest.get(id),total=delivered(r.price);
    if(!prev || r.date>prev.row.date)latest.set(id,{row:r,total});
    else if(r.date===prev.row.date && total!==prev.total)prev.total=null;
  }
  return new Map(rows.map(r=>{
    const prev=r.date && latest.get(key(r,month(r)-1));
    return [r,priceDifference(prev && exactMatch(prev.row.price,r.price) ? prev.total : null,delivered(r.price))];
  }));
}
