export type CostKind="material"|"equipment"|"labor"|"machine";

export interface InputPrice {
  id:string;
  code:string;
  name:string;
  kind:CostKind;
  unit:string;
  price:number|null;
  freight:number;
  source:"quote"|"norm"|"manual";
  supplier:string;
  date:string;
  note:string;
  versionId:string|null;
  sheet:string;
  row:number;
}

export interface EstimateGroup {
  id:string;
  name:string;
  overhead:number;
  other:number;
  profit:number;
  vat:number;
  temporary:number;
  reference:number|null;
  versionId:string|null;
}

export interface EstimateWork {
  id:string;
  group:string;
  code:string;
  name:string;
  unit:string;
  quantity:number|null;
  parts:{input:string;usage:number;factor:number}[];
  extra:Record<CostKind,number>;
  row:number;
}

export type EstimateData={prices:InputPrice[]; groups:EstimateGroup[]; works:EstimateWork[]};
export interface EstimateBook extends EstimateData {
  revision:number;
  admin:boolean;
  editors:string[];
  members:{id:string;name:string;company:string|null}[];
}

export interface TimelineTask {
  code:string;
  name:string;
  start:string;
  finish:string;
  actualStart:string|null;
  actualFinish:string|null;
  progress:number;
  guids:string[];
}
