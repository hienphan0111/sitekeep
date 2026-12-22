import type {ExecutionView,FieldEntry,FieldIssue} from "./execution.js";

export type FinancePayload=(
  | {kind:"advance";amount:number}
  | {kind:"refund";amount:number}
  | {kind:"release";amount:number;requestId:string}
  | {kind:"request";certificateId:string;owner:string;contractNo:string;packageName:string;invoice:string;attachments:string;
      recovery:number;retention:number;deduction:number;tax:number;vat:number|null;variationValue?:number|null}
) & {code:string;title:string;date:string;note:string};

export type FinanceSnapshot={
  revision:number;revised:number;certified:number;paid:number;previousPaid:number;
  advances:number;outstandingAdvance:number;cashPaid:number;retained:number;
};
export type FinanceEntry=FinancePayload & {
  id:string;status:"draft"|"approved"|"rejected";value:number|null;
  author:string;updatedAt:string;decidedAt:string|null;decidedBy:string|null;reason:string;
  snapshot:FinanceSnapshot|null;
};
export type FinanceCommand=
  | {action:"financeSave";id?:string;payload:FinancePayload}
  | {action:"financeApprove";id:string}
  | {action:"financeReject";id:string;reason:string};
export type FinanceIssue="advanceLimit"|"retentionLimit"|"requestLimit"|"hasRequest"|"financeDate"|"vatLimit"|"variationLimit"|"reasonRequired"|"financeInvalid";
export type FinanceTotals={
  advances:number;refunds:number;recovered:number;outstandingAdvance:number;
  retention:number;released:number;retained:number;deductions:number;tax:number;
  cashPaid:number;due:number;
};
export type CertificateBalance={
  certificate:Extract<FieldEntry,{kind:"certificate"}>;request?:Extract<FinanceEntry,{kind:"request"}>;
  paid:number;due:number;released:number;retained:number;
};
export type PortfolioRow=FinanceTotals & {
  id:string;number:number;title:string;party:string;date:string;parentId:string|null;bookRevision:number;
  original:number;revised:number;certified:number;paid:number;budget:number|null;revision:number;
};

const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const key=(s:string)=>s.normalize("NFC").trim().toLowerCase().replace(/\s+/g," ");
const validDate=(s:string)=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const invalid=(error:FieldIssue)=>({error});
type Request=Extract<FinanceEntry,{kind:"request"}>;
const withheld=(r:Extract<FinancePayload,{kind:"request"}>)=>r.recovery+r.retention+r.deduction+r.tax;

export function financeBalances(v:Pick<ExecutionView,"entries"|"finance">):CertificateBalance[]{
  const requests=new Map<string,Request>(),paid=new Map<string,number>(),released=new Map<string,number>();
  for(const e of v.finance??[]){
    if(e.status!=="approved")continue;
    if(e.kind==="request")requests.set(e.certificateId,e);
    if(e.kind==="release")released.set(e.requestId,(released.get(e.requestId)??0)+e.amount);
  }
  for(const e of v.entries)if(e.kind==="payment"&&e.status==="approved")paid.set(e.certificateId,(paid.get(e.certificateId)??0)+e.amount);
  const balances:CertificateBalance[]=[];
  for(const certificate of v.entries){
    if(certificate.kind!=="certificate"||certificate.status!=="approved")continue;
    const request=requests.get(certificate.id),used=paid.get(certificate.id)??0;
    const returned=request?released.get(request.id)??0:0;
    balances.push({certificate,request,paid:used,due:certificate.value!-used-(request?withheld(request):0),
      retained:(request?.retention??0)-returned,released:returned});
  }
  return balances;
}

export function fieldFinance(v:ExecutionView):FinanceTotals{
  let advances=0,refunds=0,recovered=0,retention=0,released=0,deductions=0,tax=0;
  for(const e of v.finance??[]){
    if(e.status!=="approved")continue;
    switch(e.kind){
      case "advance":advances+=e.amount;break;
      case "refund":refunds+=e.amount;break;
      case "release":released+=e.amount;break;
      case "request":recovered+=e.recovery;retention+=e.retention;deductions+=e.deduction;tax+=e.tax;break;
    }
  }
  return {advances,refunds,recovered,retention,released,deductions,tax,
    retained:retention-released,outstandingAdvance:advances-refunds-recovered,
    cashPaid:advances-refunds+v.paid+released,due:v.certified-v.paid-recovered-retention-deductions-tax};
}

// Reserve amounts already allocated to retention or write-offs even if cash has not moved.
export function fieldHeadroom(v:ExecutionView){
  const f=fieldFinance(v);
  return v.revised-f.cashPaid-f.retained-f.deductions-f.tax;
}

// Preserve legacy entry dates until a financial decision establishes the first
// settlement cutoff. Later postings cannot borrow limits from a future period.
export function financeCutoff(v:ExecutionView,forSettlement=false){
  const finance=v.finance??[];
  if(!forSettlement&&!finance.some(e=>e.status==="approved"))return v.contract.content.date;
  let date=v.contract.content.date;
  for(const group of [v.entries,finance])for(const e of group){
    if(e.status==="approved"&&e.date>date)date=e.date;
  }
  return date;
}

export function previewFinance(v:ExecutionView,p:FinancePayload,id?:string):{value:number}|{error:FieldIssue}{
  if(v.contract.stage!=="contract"||!v.contract.finalizedAt)return invalid("closed");
  if(!p.title.trim()||!p.code.trim()||p.title.length>250||p.code.length>80||p.note.length>1500)return invalid("financeInvalid");
  const entries=v.finance??[];
  if(entries.some(e=>e.id!==id&&e.kind===p.kind&&key(e.code)===key(p.code)))return invalid("duplicate");
  if(!validDate(p.date)||p.date<financeCutoff(v,true))return invalid("financeDate");
  const f=fieldFinance(v);
  if(p.kind!=="request"){
    if(!safe(p.amount)||!p.amount)return invalid("financeInvalid");
    if(p.kind==="advance"&&(p.amount>fieldHeadroom(v)||!safe(f.advances+p.amount)))return invalid("advanceLimit");
    if(p.kind==="refund"&&p.amount>f.outstandingAdvance)return invalid("advanceLimit");
    if(p.kind==="release"){
      const b=financeBalances(v).find(b=>b.request?.id===p.requestId);
      if(!b||p.amount>b.retained)return invalid("retentionLimit");
    }
    return {value:p.amount};
  }
  if([p.owner,p.contractNo,p.packageName].some(s=>!s.trim()||s.length>250)||p.invoice.length>250||p.attachments.length>1000||
    ![p.recovery,p.retention,p.deduction,p.tax].every(safe))return invalid("financeInvalid");
  const b=financeBalances(v).find(b=>b.certificate.id===p.certificateId);
  if(!b)return invalid("certificate");
  if(b.request)return invalid("hasRequest");
  if(p.vat!==null&&(!safe(p.vat)||p.vat>b.certificate.value!))return invalid("vatLimit");
  if(p.variationValue!=null&&(!safe(p.variationValue)||p.variationValue>b.certificate.value!))return invalid("variationLimit");
  if(p.recovery>f.outstandingAdvance)return invalid("advanceLimit");
  if(withheld(p)>0&&!p.note.trim())return invalid("reasonRequired");
  if(b.due<=0||withheld(p)>b.due)return invalid("requestLimit");
  if(p.retention+p.tax+p.deduction>fieldHeadroom(v))return invalid("advanceLimit");
  return {value:b.due-withheld(p)};
}

export function changeFinance(v:ExecutionView,cmd:FinanceCommand,who:{id:string;at:string;by:string}):ExecutionView|{error:FieldIssue}{
  if(!v.admin&&cmd.action!=="financeSave")return invalid("permission");
  if(v.contract.stage!=="contract"||!v.contract.finalizedAt)return invalid("closed");
  const entries=v.finance??[];
  const prev=cmd.id?entries.find(e=>e.id===cmd.id):undefined;
  if(cmd.id&&!prev)return invalid("notFound");
  if(prev&&prev.status!=="draft")return invalid("closed");
  let next:FinanceEntry;
  if(cmd.action==="financeSave"){
    if(prev&&prev.kind!==cmd.payload.kind)return invalid("financeInvalid");
    if(!prev&&entries.some(e=>e.id===who.id))return invalid("duplicate");
    const result=previewFinance(v,cmd.payload,cmd.id);
    if("error" in result)return result;
    next={...cmd.payload,id:cmd.id??who.id,author:who.by,updatedAt:who.at,status:"draft",
      value:null,snapshot:null,reason:"",decidedBy:null,decidedAt:null};
  }else{
    if(!prev)return invalid("notFound");
    const decision={decidedBy:who.by,decidedAt:who.at};
    if(cmd.action==="financeReject"){
      const reason=cmd.reason.trim();
      if(!reason||reason.length>1000)return invalid("reasonRequired");
      next={...prev,...decision,status:"rejected",reason};
    }else{
      const result=previewFinance(v,prev,prev.id);
      if("error" in result)return result;
      const f=fieldFinance(v);
      const snapshot=prev.kind==="request"?{
        revision:v.revision+1,revised:v.revised,certified:v.certified,paid:v.paid,
        previousPaid:financeBalances(v).find(b=>b.certificate.id===prev.certificateId)!.paid,
        advances:f.advances,outstandingAdvance:f.outstandingAdvance-prev.recovery,cashPaid:f.cashPaid,retained:f.retained+prev.retention
      }:null;
      next={...prev,...decision,status:"approved",value:result.value,snapshot};
    }
  }
  return {...v,revision:v.revision+1,finance:[...entries.filter(e=>e.id!==next.id),next]};
}
