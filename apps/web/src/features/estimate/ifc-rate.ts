import {roundDong} from "@sitekeep/shared";
import type { EstimateBook } from "@sitekeep/shared";
import { nextId, unitOf, type Book } from "../coordination/boq-editor";
import { calculateEstimate } from "./calculate";

export function unitScale(raw:string) {
  const m=/^(?:([1-9][0-9]{0,5})\s*)?([^0-9\s]+[23]?)$/u.exec(raw.trim().toLowerCase());
  if(!m) return;
  const symbol=m[2]!;
  const unit=unitOf(symbol==="chiếc" ? "cái" : symbol);
  return unit ? {unit,scale:Number(m[1] ?? 1)} : undefined;
}

type Option={
  id:string;
  code:string;
  name:string;
  label:string;
  unit:string;
  price:number|null;
  source:string;
};

function truncate(text:string,max:number) {
  if(text.length<=max) return text;
  return text.slice(0,max-1).replace(/[\uD800-\uDBFF]$/,"")+"…";
}

// The BOQ is a copy at the selected revision. Never retain a reference to a mutable price row.
export function estimateOptions(book:EstimateBook,t:(key:"material"|"labor"|"equipment"|"machine"|"estimate"|"row"|"file"|"work")=>string):Option[] {
  const groups=new Map(book.groups.map(g=>[g.id,g]));
  function source(sheet:string,row:number,versionId:string|null,unit:string,detail:string) {
    return truncate([t("estimate")+" #"+book.revision,sheet,row ? t("row")+" "+row : "",versionId && t("file")+" "+versionId,unit,detail]
      .filter(Boolean).join(" · "),200);
  }
  const works=calculateEstimate(book).works.map(({work:w,unitPrice})=>{
    const group=groups.get(w.group);
    return {id:"work:"+w.id,code:w.code,name:w.name,unit:w.unit,price:unitPrice,
      label:[t("work"),w.code,w.name,w.unit,group?.name,w.row && t("row")+" "+w.row].filter(Boolean).join(" · "),
      source:source("Giá tổng hợp",w.row,group?.versionId ?? null,w.unit,[w.code,group?.name].filter(Boolean).join(" · "))};
  });
  const prices=book.prices.map(p=>{
    const kind=t(p.kind);
    return {id:"price:"+p.id,code:p.code,name:p.name,unit:p.unit,price:p.price===null ? null : p.price+p.freight,
      label:[kind,p.code,p.name,p.unit,p.supplier,p.date,p.row && t("row")+" "+p.row].filter(Boolean).join(" · "),
      source:source(p.sheet || kind,p.row,p.versionId,p.unit,[p.code,p.supplier,p.date].filter(Boolean).join(" · "))};
  });
  return [...works,...prices];
}

type Rate=Book["rates"][number];
export type PlannedRate={draft:Book;rate:Rate;previous?:Rate;index:number;scale:number};

export function planRate(book:Book,item:Option,requested:string):PlannedRate|{error:"unsupported"|"missing"|"range"|"invalid"|"duplicate"|"mismatch"|"full"} {
  const basis=unitScale(item.unit);
  if (!basis) return {error:"unsupported"};
  if (item.price===null) return {error:"missing"};
  const price=roundDong(item.price/basis.scale);
  if (!Number.isSafeInteger(price) || price<0 || price>1e12 || (price===0 && item.price!==0))
    return {error:"range"};
  const code=requested.trim().toUpperCase();
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(requested.trim()))
    return {error:"invalid"};
  const duplicates=book.rates.filter(r=>r.code.trim().toUpperCase()===code);
  if (duplicates.length>1) return {error:"duplicate"};
  const previous=duplicates[0];
  if (previous && previous.unit!==basis.unit) return {error:"mismatch"};
  if (!previous && book.rates.length>=1000) return {error:"full"};
  const rate:Rate={id:previous?.id ?? nextId(book),code,name:previous?.name || truncate(item.name,160),unit:basis.unit,
    price:String(price),source:item.source};
  const rates=[...book.rates];
  const index=previous ? rates.indexOf(previous) : rates.length;
  rates[index]=rate;
  return {draft:{...book,rates},rate,previous,index,scale:basis.scale};
}
