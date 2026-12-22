import type {InputPrice} from "./estimates.js";
import {calculateEstimate,roundDong} from "./costing.js";
import {addFieldQuantity as add} from "./execution.js";
import type {SupplyCommand,SupplyEntry,SupplyIssue,SupplyItem,SupplyPayload,SupplySnapshot,
  SupplyTotals,SupplyView,SupplyWarning} from "./supply.js";

const norm=(s:string)=>s.normalize("NFC").trim().toLowerCase().replace(/\s+/g," ");
const unit=(s:string)=>norm(s).replace(/²/g,"2").replace(/³/g,"3");
const material=(p:InputPrice)=>p.kind==="material"||p.kind==="equipment";
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const delivered=(p:InputPrice)=>p.price===null?null:p.price+p.freight;
const warehouseKey=(orderId:string,warehouse:string)=>JSON.stringify([orderId,norm(warehouse)]);
export const sameSupplySpec=(a:InputPrice,b:InputPrice)=>a.kind===b.kind&&unit(a.unit)===unit(b.unit)&&
  (a.code.trim()?norm(a.code)===norm(b.code):!b.code.trim()&&norm(a.name)===norm(b.name));

export function supplyDate(v:SupplyView){
  let date="1900-01-01";
  for(const e of v.entries)if(e.status==="approved"&&e.date>date)date=e.date;
  return date;
}

export function supplyOffers(v:SupplyView,input:InputPrice):InputPrice[]{
  return v.book.prices.filter(p=>material(p)&&sameSupplySpec(input,p)&&p.supplier.trim()&&p.price!==null&&delivered(p)!>0)
    .sort((a,b)=>delivered(a)!-delivered(b)!);
}

function newItem(input:InputPrice,planned:number|null):SupplyItem{
  // Remove floating-point noise at the entry precision without rounding away
  // meaningful fractions inherited from the estimate.
  if(planned!==null){
    const rounded=Number(planned.toFixed(6));
    if(Math.abs(rounded-planned)<=4*Number.EPSILON*planned)planned=rounded;
  }
  const rate=delivered(input);
  const cost=rate===null||planned===null?null:roundDong(rate*planned);
  const budget=cost!==null&&integer(cost)?cost:null;
  return {input,planned,rate,budget,requested:0,ordered:0,received:0,issued:0,stock:0,committed:0,paid:0,
    warnings:budget===null?["unpriced"]:[]};
}

export function supplyTotals(v:SupplyView):SupplyTotals{
  const {consumption,prices}=calculateEstimate(v.book);
  const items=new Map<string,SupplyItem>();
  for(const input of v.book.prices){
    if(!material(input)||!consumption.has(input.id))continue;
    items.set(input.id,newItem(input,consumption.get(input.id)??null));
  }
  const requests=new Map<string,SupplyTotals["requests"][number]>();
  const orders=new Map<string,SupplyTotals["orders"][number]>();
  const stocks=new Map<string,SupplyTotals["stocks"][number]>();
  let budget:number|null=0,committed=0,paid=0;
  // Approval appends a decision, so a referenced document always precedes its children.
  for(const e of v.entries){
    if(e.status!=="approved")continue;
    const input=e.snapshot.input;
    let row=items.get(input.id);
    if(!row||!sameSupplySpec(row.input,input)){
      // An IFC-only purchase may have a current price but no estimate work line.
      // Keep its budget unknown and fall back to history only for removed or replaced items.
      const current=prices.get(input.id);
      row=newItem(current&&sameSupplySpec(current,input)?current:input,null);
      items.set(input.id,row);
    }
    if(e.kind==="request"){
      requests.set(e.id,{request:e,ordered:0,remaining:e.quantity});
      row.requested=add(row.requested,e.quantity);
    }else if(e.kind==="order"){
      const parent=requests.get(e.requestId)!;
      parent.ordered=add(parent.ordered,e.quantity);
      parent.remaining=add(parent.remaining,-e.quantity);
      const amount=e.snapshot.value!;
      orders.set(e.id,{order:e,received:0,remaining:e.quantity,paid:0,due:amount});
      row.ordered=add(row.ordered,e.quantity);
      row.committed+=amount;
      committed+=amount;
      if(row.rate!==null&&e.price+e.freight>row.rate&&!row.warnings.includes("higherPrice"))row.warnings.push("higherPrice");
    }else{
      const parent=orders.get(e.orderId)!;
      if(e.kind==="payment"){
        parent.paid+=e.amount;
        parent.due-=e.amount;
        row.paid+=e.amount;
        paid+=e.amount;
        continue;
      }
      const key=warehouseKey(e.orderId,e.warehouse);
      const warehouse=stocks.get(key)??{order:parent.order,warehouse:e.warehouse.trim(),received:0,issued:0,adjustment:0,stock:0};
      if(e.kind==="receipt"){
        parent.received=add(parent.received,e.quantity);
        parent.remaining=add(parent.remaining,-e.quantity);
        warehouse.received=add(warehouse.received,e.quantity);
        row.received=add(row.received,e.quantity);
      }else if(e.kind==="issue"){
        warehouse.issued=add(warehouse.issued,e.quantity);
        row.issued=add(row.issued,e.quantity);
      }else warehouse.adjustment=add(warehouse.adjustment,e.snapshot.delta!);
      warehouse.stock=add(warehouse.stock,e.snapshot.delta!);
      row.stock=add(row.stock,e.snapshot.delta!);
      stocks.set(key,warehouse);
    }
  }
  for(const item of items.values()){
    if(item.planned!==null&&Math.max(item.requested,item.issued)>item.planned)item.warnings.push("overNorm");
    if(item.budget!==null&&item.committed>item.budget)item.warnings.push("overBudget");
    if(item.budget===null||budget===null||!integer(budget+item.budget))budget=null;
    else budget+=item.budget;
  }
  return {items:[...items.values()],requests:[...requests.values()],orders:[...orders.values()],
    stocks:[...stocks.values()],budget,committed,paid};
}

const invalid=(error:SupplyIssue)=>({error});
const label=(s:string)=>!!s.trim()&&s.length<=250;
const validDate=(s:string)=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validRate=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1e12;
const quantity=(n:number)=>validRate(n)&&n===Number(n.toFixed(6));

// At very large quantities a micro-unit update can round away in Number.
// Require the exact movement to be recoverable from the new balance.
function exact(a:number,b:number){
  const total=add(a,b);
  return Math.abs(total)<=Number.MAX_SAFE_INTEGER&&add(total,-a)===b&&add(total,-b)===a;
}

export function supplyNeedsNote(p:SupplyPayload,warnings:SupplyWarning[]){
  return (p.kind==="order"&&p.offerId===null)||warnings.some(k=>k==="overNorm"||k==="overBudget"||k==="stockDifference"||k==="aboveLowest");
}

export function previewSupply(v:SupplyView,p:SupplyPayload,id?:string):{snapshot:SupplySnapshot}|{error:SupplyIssue}{
  if(!p.code.trim()||p.code.length>80||p.note.length>1500)return invalid("invalid");
  if(!validDate(p.date)||p.date<supplyDate(v))return invalid("date");
  if(v.entries.some(e=>e.id!==id&&e.kind===p.kind&&norm(e.code)===norm(p.code)))return invalid("duplicate");
  if(p.kind!=="payment"&&(!quantity(p.quantity)||(p.kind!=="count"&&!p.quantity)))return invalid("invalid");
  const totals=supplyTotals(v);
  const warnings:SupplyWarning[]=[];
  const snapshot=(row:SupplyItem,value:number|null,offer:InputPrice|null=null):SupplySnapshot=>({
    input:{...row.input},bookRevision:v.bookRevision,planned:row.planned,rate:row.rate,value,warnings,
    before:null,delta:null,offer:offer&&{...offer}
  });
  if(p.kind==="request"){
    if(!validDate(p.needBy)||p.needBy<p.date)return invalid("date");
    const input=v.book.prices.find(i=>i.id===p.inputId&&material(i));
    if(!input)return invalid("notFound");
    const source=p.source;
    if(source&&(!source.versionId||!source.code.trim()||!integer(source.revision)||!validRate(source.usage)||
      !Number.isFinite(source.quantity)||source.quantity<=0||Number((source.quantity*source.usage).toFixed(6))!==p.quantity))return invalid("model");
    const item=totals.items.find(i=>i.input.id===input.id)??newItem(input,null);
    if(!sameSupplySpec(input,item.input))return invalid("staleSource");
    if(!exact(item.requested,p.quantity))return invalid("limit");
    if(item.budget===null)warnings.push("unpriced");
    if(item.planned!==null&&add(item.requested,p.quantity)>item.planned)warnings.push("overNorm");
    const value=item.rate===null?null:roundDong(item.rate*p.quantity);
    if(value!==null&&!integer(value))return invalid("limit");
    return {snapshot:snapshot(item,value)};
  }
  if(p.kind==="order"){
    const parent=totals.requests.find(r=>r.request.id===p.requestId);
    if(!parent)return invalid("notFound");
    if(p.quantity>parent.remaining)return invalid("requestLimit");
    if(!validDate(p.delivery)||p.delivery<p.date)return invalid("date");
    if(!label(p.supplier)||p.terms.length>1000)return invalid("invalid");
    const rate=p.price+p.freight;
    if(!validRate(p.price)||!validRate(p.freight)||rate<=0)return invalid("missingPrice");
    const input=parent.request.snapshot.input;
    const offers=supplyOffers(v,input);
    const offer=offers.find(o=>o.id===p.offerId)??null;
    if(p.offerId!==null&&(!offer||offer.supplier.trim()!==p.supplier.trim()||offer.price!==p.price||offer.freight!==p.freight))return invalid("notMatched");
    const item=totals.items.find(i=>i.input.id===input.id)!;
    if(!exact(parent.remaining,-p.quantity)||!exact(parent.ordered,p.quantity)||!exact(item.ordered,p.quantity))return invalid("limit");
    const value=roundDong(rate*p.quantity);
    if(!integer(totals.committed+value)||value===0)return invalid("limit");
    if(item.budget===null)warnings.push("unpriced");
    if(item.rate!==null&&rate>item.rate)warnings.push("higherPrice");
    if(item.budget!==null&&item.committed+value>item.budget)warnings.push("overBudget");
    if(offers[0]&&rate>delivered(offers[0])!)warnings.push("aboveLowest");
    return {snapshot:{...snapshot(item,value,offer),input:{...input}}};
  }
  const parent=totals.orders.find(o=>o.order.id===p.orderId);
  if(!parent)return invalid("notFound");
  const {order}=parent;
  // Post against the issued PO even when the source estimate or quote was removed.
  const rate=order.price+order.freight;
  const basis=order.snapshot;
  if(p.kind==="payment"){
    if(!integer(p.amount)||!p.amount)return invalid("invalid");
    if(p.amount>parent.due)return invalid("payLimit");
    if(parent.paid+p.amount>roundDong(parent.received*rate))warnings.push("aheadOfReceipt");
    return {snapshot:{...basis,value:p.amount,warnings}};
  }
  if(!label(p.warehouse))return invalid("invalid");
  const stock=totals.stocks.find(s=>s.order.id===order.id&&norm(s.warehouse)===norm(p.warehouse));
  const before=stock?.stock??0;
  const item=totals.items.find(i=>i.input.id===basis.input.id)!;
  if(p.kind==="receipt"){
    if(p.quantity>parent.remaining)return invalid("orderLimit");
    if(!exact(parent.remaining,-p.quantity)||!exact(parent.received,p.quantity)||
      !exact(stock?.received??0,p.quantity)||!exact(item.received,p.quantity))return invalid("limit");
  }else if(p.kind==="issue"){
    if(p.quantity>before)return invalid("stockLimit");
    if(!label(p.zone)||!label(p.storey))return invalid("invalid");
    if(p.link&&(!p.link.versionId||!p.link.guid.trim()||p.link.guid.length>22))return invalid("model");
    if(!exact(stock?.issued??0,p.quantity)||!exact(item.issued,p.quantity))return invalid("limit");
    if(item.planned!==null&&add(item.issued,p.quantity)>item.planned)warnings.push("overNorm");
  }else{
    if(!stock)return invalid("notFound");
    if(p.quantity!==before)warnings.push("stockDifference");
  }
  const delta=p.kind==="count"?add(p.quantity,-before):p.kind==="issue"?-p.quantity:p.quantity;
  const value=roundDong((p.kind==="count"?delta:p.quantity)*rate);
  if(!Number.isSafeInteger(value)||!quantity(add(before,delta))||!exact(before,delta)||!exact(item.stock,delta))return invalid("limit");
  if(p.kind==="count"&&(add(before,delta)!==p.quantity||!exact(stock!.adjustment,delta)))return invalid("limit");
  return {snapshot:{...basis,value,warnings,before,delta}};
}

export function changeSupply(v:SupplyView,cmd:SupplyCommand,who:{id:string;at:string;by:string}):SupplyView|{error:SupplyIssue}{
  if(cmd.action!=="save"&&!v.admin)return invalid("permission");
  const prev=cmd.id?v.entries.find(e=>e.id===cmd.id):undefined;
  if(cmd.id&&!prev)return invalid("notFound");
  if(prev&&prev.status!=="draft")return invalid("closed");
  let next:SupplyEntry;
  if(cmd.action==="reject"){
    if(!prev)return invalid("notFound");
    const reason=cmd.reason.trim();
    if(!reason||reason.length>1000)return invalid("reasonRequired");
    next={...prev,status:"rejected",reason,decidedBy:who.by,decidedAt:who.at};
  }else{
    const p=cmd.action==="save"?cmd.payload:prev;
    if(!p)return invalid("notFound");
    if(prev&&prev.kind!==p.kind)return invalid("invalid");
    if(!prev&&v.entries.some(e=>e.id===who.id))return invalid("duplicate");
    if(cmd.action==="approve"&&(p.kind==="request"||p.kind==="order")&&prev?.snapshot.bookRevision!==v.bookRevision)return invalid("staleSource");
    const result=previewSupply(v,p,prev?.id);
    if("error" in result)return result;
    const {snapshot}=result;
    if(cmd.action==="approve"&&p.kind==="count"&&snapshot.before!==prev?.snapshot.before)return invalid("staleCount");
    if(!p.note.trim()&&supplyNeedsNote(p,snapshot.warnings))return invalid("reasonRequired");
    next=cmd.action==="save"?{...p,id:prev?.id??who.id,status:"draft",author:who.by,updatedAt:who.at,
      decidedAt:null,decidedBy:null,reason:"",snapshot}:
      {...prev!,snapshot,status:"approved",decidedAt:who.at,decidedBy:who.by};
  }
  return {...v,revision:v.revision+1,entries:[...v.entries.filter(e=>e.id!==next.id),next]};
}
