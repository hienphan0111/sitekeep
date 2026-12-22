import type {BoqReport,InputPrice,SupplyOrder,SupplySource} from "@sitekeep/shared";

export function purchaseNumber(text:string,zero=false){
  const raw=text.trim();
  if(!/^\d+(?:[.,]\d{1,6})?$/.test(raw))return null;
  const [whole,fraction=""]=raw.split(/[.,]/);
  const digits=fraction.replace(/0+$/,"");
  const canonical=whole.replace(/^0+(?=\d)/,"")+(digits?"."+digits:"");
  const n=Number(canonical);
  return (n>0||zero)&&n<=1e12&&String(n)===canonical?n:null;
}

export function quantityText(n:number|null){
  if(n===null||!Number.isFinite(n)||n>1e12)return "";
  const rounded=Number(n.toFixed(6));
  return rounded>0?String(rounded):"";
}

export function sourceFrom(report:BoqReport|undefined,versionId:string,code:string,factor:string):SupplySource|null{
  if(!report||report.to.id!==versionId)return null;
  const usage=purchaseNumber(factor);
  const quantity=report.after.lines.find(line=>line.code===code)?.quantity;
  if(!usage||!quantity||quantity<=0||!Number.isFinite(quantity))return null;
  return {versionId,revision:report.revision,code,quantity,usage};
}

export function offerKey(order:SupplyOrder|undefined,offers:InputPrice[]){
  if(!order)return "";
  if(!order.offerId)return "manual";
  const p=offers.find(p=>p.id===order.offerId);
  const old=order.snapshot.offer;
  return p&&old&&p.supplier.trim()===order.supplier&&p.price===order.price&&p.freight===order.freight&&
    p.versionId===old.versionId&&p.row===old.row&&p.sheet===old.sheet&&p.date===old.date?p.id:"";
}

export function offerTerms(key:string,offers:InputPrice[],manual:{supplier:string;price:string;freight:string}){
  if(key!=="manual"){
    const p=offers.find(p=>p.id===key);
    return !p||p.price===null?null:{offerId:p.id,supplier:p.supplier.trim(),price:p.price,freight:p.freight};
  }
  const supplier=manual.supplier.trim(),price=purchaseNumber(manual.price,true),freight=purchaseNumber(manual.freight,true);
  return !supplier||price===null||freight===null||price+freight<=0?null:{offerId:null,supplier,price,freight};
}
