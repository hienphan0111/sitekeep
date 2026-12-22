import {remainingFieldQuantity,type FieldEntry,type FieldLine,type FieldPayload} from "@sitekeep/shared";

export type Variation=Extract<FieldPayload,{kind:"variation"}>;
export type ChangeEntry=Extract<FieldEntry,{kind:"variation"}>;

export function earliestChange(contractDate:string,entries:readonly Pick<FieldEntry,"date"|"kind"|"status">[]){
  return entries.reduce((date,e)=>e.status==="approved"&&e.kind!=="payment"&&e.date>date?e.date:date,contractDate);
}

export function budgetPosition(limit:number|null,amount:number){
  return {margin:limit===null?null:limit-amount,ratio:limit?amount/limit:null};
}

export function budgetItems(lines:FieldLine[]){
  return lines.map(l=>({...l,direct:l.rate*l.quantity,delta:Number((l.quantity-l.original).toFixed(6)),
    remaining:remainingFieldQuantity(l)}));
}

// The same code can occur in different scopes. Changes are always keyed by the contract line UUID.
export function impactRows(lines:FieldLine[],change:Pick<Variation,"changes"|"additions">){
  const index=new Map(lines.map(l=>[l.id,l]));
  const updated=change.changes.map(({id,quantity})=>{
    const l=index.get(id)!;
    return {...l,quantity,direct:l.rate*quantity,added:false};
  });
  return [...updated,...change.additions.map(l=>({...l,direct:l.rate*l.quantity,added:true}))];
}
