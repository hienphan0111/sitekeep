import type {FieldEntry,FieldQuantity} from "@sitekeep/shared";

export type Certificate=Extract<FieldEntry,{kind:"certificate"}>;
export type Payment=Extract<FieldEntry,{kind:"payment"}>;

export function certificateBalances(entries:FieldEntry[]){
  const paidById=new Map<string,number>();
  for(const p of entries){
    if(p.kind!=="payment" || p.status!=="approved")continue;
    paidById.set(p.certificateId,(paidById.get(p.certificateId)??0)+p.amount);
  }
  return entries.filter((e):e is Certificate=>e.kind==="certificate"&&e.status==="approved").map(certificate=>{
    const paid=paidById.get(certificate.id)??0;
    return {certificate,paid,due:(certificate.value??0)-paid};
  });
}

export function certificateDates(entries:FieldEntry[],contractDate:string,today:string){
  let start=contractDate,date=contractDate;
  for(const e of entries){
    if(e.status!=="approved" || e.kind==="payment")continue;
    if(date<e.date)date=e.date;
    if(e.kind==="certificate" && e.end>=start){
      const d=new Date(e.end+"T00:00:00Z");
      d.setUTCDate(d.getUTCDate()+1);
      start=d.toISOString().slice(0,10);
    }
  }
  const end=start>today?start:today;
  return {start,end,date:date>end?date:end};
}

// Keep typed text across page/filter changes. Invalid values on hidden rows must block submission.
export function periodQuantities(input:Record<string,string>,remaining?:ReadonlyMap<string,number>):FieldQuantity[]|null{
  const rows:FieldQuantity[]=[];
  for(const [id,text] of Object.entries(input)){
    const raw=text.trim();
    if(!raw)continue;
    const quantity=Number(raw.replace(",","."));
    if(remaining?.get(id)===quantity&&quantity>0&&String(quantity)===raw.replace(",",".")){
      rows.push({id,quantity});continue;
    }
    if(!/^\d+(?:[.,]\d{1,6})?$/.test(raw)||quantity>1e12)return null;
    if(quantity>0)rows.push({id,quantity});
  }
  return rows;
}
