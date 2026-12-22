import type {FinancePayload,FinanceEntry} from "@sitekeep/shared";

export type FinanceKind=FinancePayload["kind"];
type Dated=Pick<FinanceEntry,"date"|"status">;
export function financeFloor(contractDate:string,entries:readonly Dated[],finance:readonly Dated[]=[]){
  let floor=contractDate;
  for(const group of [entries,finance])for(const row of group){
    if(row.status==="approved"&&row.date>floor)floor=row.date;
  }
  return floor;
}

export const adjustments=["recovery","retention","deduction","tax"] as const;
export function financeDraft(date:string,entry?:FinancePayload){
  const request=entry?.kind==="request"?entry:undefined;
  return {
    code:entry?.code??"",title:entry?.title??"",date:entry?.date??date,note:entry?.note??"",
    amount:entry&&"amount" in entry?String(entry.amount):"",
    requestId:entry?.kind==="release"?entry.requestId:"",
    certificateId:request?.certificateId??"",owner:request?.owner??"",contractNo:request?.contractNo??"",
    packageName:request?.packageName??"",invoice:request?.invoice??"",attachments:request?.attachments??"",
    recovery:String(request?.recovery??""),retention:String(request?.retention??""),
    deduction:String(request?.deduction??""),tax:String(request?.tax??""),
    vat:String(request?.vat??""),variationValue:String(request?.variationValue??"")
  };
}
export type FinanceDraft=ReturnType<typeof financeDraft>;

// Preserve unitemized amounts (unknown) separately from an explicit zero. Reject exponential,
// grouped and fractional input instead of guessing the user's decimal separator.
export function validAmount(raw:string){
  return /^\d+$/.test(raw.trim())&&Number.isSafeInteger(Number(raw));
}

export function financePayload(kind:FinanceKind,draft:FinanceDraft):FinancePayload|null{
  const base={code:draft.code.trim(),title:draft.title.trim(),date:draft.date,note:draft.note.trim()};
  if(kind==="request"){
    for(const name of [...adjustments,"vat","variationValue"] as const)if(draft[name].trim()&&!validAmount(draft[name]))return null;
    return {...base,kind,certificateId:draft.certificateId,owner:draft.owner.trim(),
      contractNo:draft.contractNo.trim(),packageName:draft.packageName.trim(),
      invoice:draft.invoice.trim(),attachments:draft.attachments.trim(),recovery:Number(draft.recovery),
      retention:Number(draft.retention),deduction:Number(draft.deduction),tax:Number(draft.tax),
      vat:draft.vat.trim()?Number(draft.vat):null,
      variationValue:draft.variationValue.trim()?Number(draft.variationValue):null};
  }
  const amount=Number(draft.amount);
  if(!validAmount(draft.amount)||amount===0)return null;
  return kind==="release"?{...base,kind,amount,requestId:draft.requestId}:{...base,kind,amount};
}

type Balance={certificate:{id:string};request?:{id:string};due:number;retained:number};
// Keep an existing draft's target visible when a later approval makes it ineligible.
// previewFinance blocks submission until the user updates the draft.
export function financeChoices<T extends Balance>(balances:T[],kind:FinanceKind,selected=""){
  if(kind==="request")return balances.filter(b=>b.certificate.id===selected||(!b.request&&b.due>0));
  if(kind==="release")return balances.filter(b=>b.request&&(b.request.id===selected||b.retained>0));
  return [];
}
