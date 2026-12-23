import {changeFinance,financeBalances,fieldHeadroom,financeCutoff} from "./finance.js";
import type {FinanceEntry,FinanceCommand,FinanceIssue} from "./finance.js";
import type {CostRecord,CostLine} from "./estimates.js";

export type FieldQuantity={id:string;quantity:number};
export type FieldPayload=(
  | {kind:"variation";changes:FieldQuantity[];additions:CostLine[]}
  | {kind:"certificate";inspectionIds?:string[];start:string;end:string;quantities:FieldQuantity[]}
  | {kind:"payment";certificateId:string;amount:number}
) & {code:string;date:string;title:string;note:string};
export type FieldEntry=FieldPayload & {
  /** Read-only marker for a linked certificate visible without QA access. */
  restrictedInspections?:boolean;
  id:string;status:"draft"|"approved"|"rejected";value:number|null;
  author:string;updatedAt:string;decidedAt:string|null;decidedBy:string|null;reason:string;
};
export type BudgetEvent={amount:number|null;note:string;by:string;at:string};
export type FieldData={finance?:FinanceEntry[];entries:FieldEntry[];budgets:BudgetEvent[]};
export type FieldLine=CostLine & {original:number;accepted:number};
export type ExecutionView=FieldData & {
  contract:CostRecord;revision:number;admin:boolean;
  lines:FieldLine[];budget:number|null;revised:number;certified:number;paid:number;
};
export type FieldCommand=FinanceCommand
  | {action:"save";id?:string;payload:FieldPayload}
  | {action:"approve";id:string}
  | {action:"reject";id:string;reason:string}
  | {action:"budget";amount:number|null;note:string};
export type FieldIssue=FinanceIssue|"siteHold"|"duplicate"|"invalid"|"quantity"|"budget"|"period"|"certificate"|"overpay"|"date"|"empty"|"limit"|"closed"|"notFound"|"permission"|"negative"|"conflict";
export type FieldPreview={value:number;revised:number;certified:number;paid:number}|{error:FieldIssue};

import {ledgerTotals,roundDong} from "./costing.js";
import type {CostContent} from "./estimates.js";

const key=(s:string)=>s.normalize("NFC").trim().toLowerCase().replace(/\s+/g," ");
const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const validDate=(s:string)=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const qty=(n:number)=>Number.isFinite(n)&&Math.abs(n)<=1e12&&n!==0&&Number(n.toFixed(6))===n;
// Add the stored decimal quantities without forcing imported contract rows to six places.
// Number.toString() also emits scientific notation for small residuals.
function decimal(n:number){
  const [base="0",power="0"]=String(n).split("e");
  const [whole="0",fraction=""]=base.split(".");
  return {units:BigInt(whole+fraction),exponent:Number(power)-fraction.length};
}
export function addFieldQuantity(a:number,b:number){
  if(!a||!b||Number.isInteger(a)&&Number.isInteger(b))return a+b;
  const x=decimal(a),y=decimal(b);
  const exponent=Math.min(x.exponent,y.exponent);
  const units=x.units*10n**BigInt(x.exponent-exponent)+y.units*10n**BigInt(y.exponent-exponent);
  return Number(String(units)+"e"+exponent);
}
export function remainingFieldQuantity(line:FieldLine){
  return addFieldQuantity(line.quantity,-line.accepted);
}
function afterClaim(line:FieldLine,delta:number){
  return delta===remainingFieldQuantity(line)?line.quantity:addFieldQuantity(line.accepted,delta);
}
const invalid=(error:FieldIssue)=>({error});
const baseLine=(l:CostLine):FieldLine=>({...l,accepted:0,original:l.quantity});

export function fieldView(contract:CostRecord,revision:number,data:FieldData,admin:boolean):ExecutionView{
  const lines=contract.content.lines.map(baseLine);
  const byId=new Map(lines.map(l=>[l.id,l]));
  let revised=contract.total,certified=0,paid=0;
  // Decisions are appended in approval order. Approved amounts are permanent.
  for(const e of data.entries){
    if(e.status!=="approved")continue;
    if(e.kind==="variation"){
      revised+=e.value!;
      for(const c of e.changes){
        const l=byId.get(c.id)!;
        l.quantity=addFieldQuantity(l.quantity,c.quantity);
      }
      for(const a of e.additions){
        const l={...baseLine(a),original:0};
        lines.push(l);byId.set(l.id,l);
      }
    }else if(e.kind==="certificate"){
      certified+=e.value!;
      for(const c of e.quantities){
        const l=byId.get(c.id)!;
        l.accepted=afterClaim(l,c.quantity);
      }
    }else paid+=e.amount;
  }
  return {contract,revision,admin,...data,lines,budget:data.budgets.at(-1)?.amount??null,revised,certified,paid};
}

function content(v:ExecutionView,lines:FieldLine[],accepted:boolean):CostContent{
  return {...v.contract.content,adjustment:0,lines:lines.map(({id,group,code,name,unit,rate,quantity,accepted:done})=>
    ({id,group,code,name,unit,rate,quantity:accepted?done:quantity}))};
}
// Scope charges are linear in the quantities. Price the increment and outstanding work
// directly so that neither whole-dong rounding nor subtracting large subtotals loses a claim.
function weight(v:ExecutionView,quantity:(line:FieldLine)=>number){
  const lines=v.lines.map(line=>({...line,quantity:quantity(line)}));
  return ledgerTotals(content(v,lines,false))?.groups.reduce((sum,g)=>sum+g.total,0);
}
export function certifiedContent(v:ExecutionView):CostContent|null{
  if(!v.entries.some(e=>e.kind==="certificate"&&e.status==="approved"))return null;
  const result=content(v,v.lines,true);
  const totals=ledgerTotals(result);
  return totals?{...result,adjustment:v.certified-totals.subtotal}:null;
}

export function previewField(v:ExecutionView,p:FieldPayload,id?:string):FieldPreview{
  if(v.contract.stage!=="contract"||!v.contract.finalizedAt)return invalid("closed");
  if(!p.title.trim()||!p.code.trim()||p.title.length>250||p.code.length>80||p.note.length>1500)return invalid("invalid");
  if(!validDate(p.date)||p.date<v.contract.content.date)return invalid("date");
  if(p.date<financeCutoff(v))return invalid("financeDate");
  if(v.entries.some(e=>e.id!==id&&e.kind===p.kind&&key(e.code)===key(p.code)))return invalid("duplicate");
  const {paid,revised,certified}=v;
  if(p.kind==="payment"){
    if(!safe(p.amount)||p.amount===0)return invalid("invalid");
    const b=financeBalances(v).find(b=>b.certificate.id===p.certificateId);
    if(!b)return invalid("certificate");
    if(p.date<(b.request??b.certificate).date)return invalid("date");
    if(p.amount>b.due)return invalid("overpay");
    if(p.amount>fieldHeadroom(v))return invalid("advanceLimit");
    return {paid:paid+p.amount,certified,revised,value:p.amount};
  }
  const approved=v.entries.filter(e=>e.status==="approved"&&e.kind!=="payment");
  if(approved.some(e=>e.date>p.date))return invalid("date");
  if(p.kind==="certificate"){
    if(!validDate(p.start)||!validDate(p.end)||p.start<v.contract.content.date||p.start>p.end||p.date<p.end||
      approved.some(e=>e.kind==="certificate"&&e.end>=p.start))return invalid("period");
  }else if(!p.note.trim())return invalid("invalid");

  const rows=p.kind==="certificate"?p.quantities:p.changes;
  if(!rows.length&&!(p.kind==="variation"&&p.additions.length))return invalid("empty");
  const changes=new Map(rows.map(q=>[q.id,q.quantity]));
  if(changes.size!==rows.length)return invalid("duplicate");
  const lines=v.lines.map(l=>({...l}));
  for(const l of lines){
    if(!changes.has(l.id))continue;
    const delta=changes.get(l.id)!;
    changes.delete(l.id);
    if(p.kind==="certificate"){
      const left=remainingFieldQuantity(l);
      // A final residual may have the original contract precision, ordinary claims cannot.
      if(!(delta>0)||delta>left||(!qty(delta)&&delta!==left))return invalid("quantity");
      const next=afterClaim(l,delta);
      if(next<=l.accepted||(delta<left&&next>=l.quantity))return invalid("quantity");
      l.accepted=next;
    }else{
      if(!qty(delta))return invalid("quantity");
      const next=addFieldQuantity(l.quantity,delta);
      if(next===l.quantity)return invalid("quantity");
      l.quantity=next;
    }
    if(l.quantity>1e12||l.quantity<l.accepted)return invalid("quantity");
  }
  if(changes.size)return invalid("notFound");

  if(p.kind==="variation"){
    if(lines.length+p.additions.length>5000)return invalid("limit");
    const ids=new Set(lines.map(l=>l.id)),codes=new Set(lines.map(l=>l.group+"|"+key(l.code)));
    const scopes=new Set(v.contract.content.scopes.map(s=>s.id));
    for(const l of p.additions){
      if(!qty(l.quantity)||l.quantity<0)return invalid("quantity");
      if(!scopes.has(l.group)||!l.code.trim()||!l.name.trim()||!l.unit.trim()||!Number.isFinite(l.rate)||l.rate<0||l.rate>1e12)return invalid("invalid");
      const code=l.group+"|"+key(l.code);
      if(ids.has(l.id)||codes.has(code))return invalid("duplicate");
      ids.add(l.id);codes.add(code);
      lines.push({...baseLine(l),original:0});
    }
    const total=ledgerTotals(content(v,lines,false))?.subtotal;
    if(total===undefined)return invalid("limit");
    const adjusted=total+v.contract.content.adjustment;
    if(!safe(adjusted)||adjusted<certified)return invalid("negative");
    if(revised-adjusted>fieldHeadroom(v))return invalid("advanceLimit");
    if(adjusted>certified&&lines.every(line=>line.quantity===line.accepted))return invalid("conflict");
    return {value:adjusted-revised,revised:adjusted,certified,paid};
  }
  const quantities=new Map(p.quantities.map(q=>[q.id,q.quantity]));
  const period=weight(v,line=>quantities.get(line.id)??0);
  const outstanding=weight(v,remainingFieldQuantity);
  if(period===undefined||outstanding===undefined||period>outstanding)return invalid("limit");
  // Distribute the remaining signed adjustment without restating approved periods.
  // Where all work is unpriced, release a fixed adjustment only at full acceptance.
  const remaining=revised-certified;
  const complete=lines.every(line=>line.accepted===line.quantity);
  const value=complete?remaining:outstanding===0?0:roundDong(remaining*(period/outstanding));
  if(!safe(value)||value>remaining)return invalid("limit");
  return {value,certified:certified+value,revised,paid};
}

type Author={id:string;at:string;by:string};
export function changeField(view:ExecutionView,cmd:FieldCommand,who:Author):ExecutionView|{error:FieldIssue}{
  if(cmd.action==="financeSave"||cmd.action==="financeApprove"||cmd.action==="financeReject")return changeFinance(view,cmd,who);
  const {contract,revision,admin,entries,budgets,finance}=view;
  if(!admin&&cmd.action!=="save")return invalid("permission");
  if(contract.stage!=="contract"||!contract.finalizedAt)return invalid("closed");
  if(cmd.action==="budget"){
    if(!cmd.note.trim()||cmd.note.length>1000||(cmd.amount!==null&&!safe(cmd.amount)))return invalid("budget");
    const entry={at:who.at,by:who.by,note:cmd.note.trim(),amount:cmd.amount};
    return fieldView(contract,revision+1,{entries,finance,budgets:[...budgets,entry]},admin);
  }
  const prev=cmd.id?entries.find(e=>e.id===cmd.id):undefined;
  if(cmd.id&&!prev)return invalid("notFound");
  if(prev&&prev.status!=="draft")return invalid("closed");
  let next:FieldEntry;
  if(cmd.action==="save"){
    if(prev&&prev.kind!==cmd.payload.kind)return invalid("invalid");
    if(!prev&&entries.some(e=>e.id===who.id))return invalid("duplicate");
    const result=previewField(view,cmd.payload,cmd.id);
    if("error" in result)return result;
    next={...cmd.payload,id:cmd.id??who.id,author:who.by,updatedAt:who.at,status:"draft",
      value:null,reason:"",decidedBy:null,decidedAt:null};
  }else{
    if(!prev)return invalid("notFound");
    const decision={decidedBy:who.by,decidedAt:who.at};
    if(cmd.action==="reject"){
      const reason=cmd.reason.trim();
      if(!reason||reason.length>1000)return invalid("invalid");
      next={...prev,...decision,status:"rejected",reason};
    }else{
      const result=previewField(view,prev,prev.id);
      if("error" in result)return result;
      next={...prev,...decision,status:"approved",value:result.value};
    }
  }
  const updated=entries.filter(e=>e.id!==next.id);
  updated.push(next);
  return fieldView(contract,revision+1,{entries:updated,budgets,finance},admin);
}
