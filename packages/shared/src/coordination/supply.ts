import type {EstimateData,InputPrice} from "./estimates.js";

export type SupplySource={versionId:string;revision:number;code:string;usage:number;quantity:number};
export type SupplyLink={versionId:string;guid:string};
export type SupplyPayload=(
  | {kind:"request";inputId:string;quantity:number;needBy:string;source:SupplySource|null}
  | {kind:"order";requestId:string;quantity:number;offerId:string|null;supplier:string;price:number;freight:number;delivery:string;terms:string}
  | {kind:"receipt";orderId:string;warehouse:string;quantity:number}
  | {kind:"issue";orderId:string;warehouse:string;quantity:number;storey:string;zone:string;link:SupplyLink|null}
  | {kind:"count";orderId:string;warehouse:string;quantity:number}
  | {kind:"payment";orderId:string;amount:number}
) & {code:string;date:string;note:string};

export type SupplyWarning="overNorm"|"overBudget"|"higherPrice"|"stockDifference"|"aboveLowest"|"unpriced"|"aheadOfReceipt";
export type SupplyIssue="invalid"|"date"|"notFound"|"duplicate"|"permission"|"closed"|"limit"|"missingPrice"|"notMatched"|"requestLimit"|"orderLimit"|"stockLimit"|"payLimit"|"reasonRequired"|"staleSource"|"staleCount"|"model";
export type SupplySnapshot={
  input:InputPrice;bookRevision:number;planned:number|null;rate:number|null;value:number|null;
  warnings:SupplyWarning[];before:number|null;delta:number|null;offer:InputPrice|null
};
export type SupplyEntry=SupplyPayload & {
  id:string;status:"draft"|"approved"|"rejected";author:string;updatedAt:string;decidedAt:string|null;decidedBy:string|null;
  reason:string;snapshot:SupplySnapshot;
};
export type SupplyView={
  admin:boolean;revision:number;bookRevision:number;book:EstimateData;entries:SupplyEntry[];
};
export type SupplyCommand=
  | {action:"save";id?:string;payload:SupplyPayload}
  | {action:"approve";id:string}
  | {action:"reject";id:string;reason:string};
export type SupplyItem={
  input:InputPrice;planned:number|null;rate:number|null;budget:number|null;
  requested:number;ordered:number;received:number;issued:number;stock:number;committed:number;paid:number;
  warnings:SupplyWarning[]
};
export type SupplyOrder=Extract<SupplyEntry,{kind:"order"}>;
export type SupplyRequest=Extract<SupplyEntry,{kind:"request"}>;
export type SupplyTotals={
  items:SupplyItem[];
  requests:{request:SupplyRequest;ordered:number;remaining:number}[];
  orders:{order:SupplyOrder;received:number;remaining:number;paid:number;due:number}[];
  stocks:{order:SupplyOrder;warehouse:string;received:number;issued:number;adjustment:number;stock:number}[];
  budget:number|null;committed:number;paid:number
};
