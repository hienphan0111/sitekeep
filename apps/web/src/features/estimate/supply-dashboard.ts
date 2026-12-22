import type {SupplyTotals} from "@sitekeep/shared";
import {norm} from "./calculate";

type Vendor={supplier:string;count:number;committed:number;paid:number;due:number;open:number;late:number};
export function supplyMetrics(t:SupplyTotals,day:string){
  const vendors=new Map<string,Vendor>();
  let open=0,late=0;
  for(const {order,paid,due,remaining} of t.orders){
    const supplier=order.supplier.trim(),key=norm(supplier);
    const row=vendors.get(key)??{supplier,count:0,committed:0,paid:0,due:0,open:0,late:0};
    row.count++;
    row.committed+=order.snapshot.value!;
    row.paid+=paid;
    row.due+=due;
    if(remaining>0){
      row.open++;open++;
      if(day>order.delivery){row.late++;late++;}
    }
    vendors.set(key,row);
  }
  return {vendors:[...vendors.values()],late,open,alerts:t.items.filter(i=>i.warnings.length).length,
    variance:t.budget===null?null:t.committed-t.budget,due:t.committed-t.paid};
}

export function supplyToday(){
  const d=new Date();
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function parsePayment(raw:string){
  const n=Number(raw);
  return /^\d+$/.test(raw.trim())&&Number.isSafeInteger(n)&&n>0?n:null;
}
