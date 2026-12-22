export type BoqUnit = "count" | "length" | "area" | "volume";
export interface BoqRate {
  code:string;
  name:string;
  unit:BoqUnit;
  price:number|null;
  source:string;
}
export interface BoqRule { ifcClass:string; type:string; material:string; code:string }
export interface BoqOverride { guid:string; code:string }
export interface BoqConfig {
  revision:number;
  rates:BoqRate[];
  rules:BoqRule[];
  overrides:BoqOverride[];
  budget:number|null;
  readers:string[];
}
export interface BoqSettings extends BoqConfig {
  admin:boolean;
  members:{id:string;name:string;company:string|null}[];
}
export type BoqIssue = "unmapped" | "ambiguous" | "duplicate" | "unmeasured" | "unpriced" | "overflow";
export interface BoqElement {
  guid:string;
  name:string|null;
  ifcClass:string;
  storey:string|null;
  type:string|null;
  material:string|null;
  code:string|null;
  quantity:number|null;
  volume:number|null;
  area:number|null;
  length:number|null;
  issue:BoqIssue|null;
  manual:boolean;
  lengthFrom:"sweep"|"axis"|null;
}
export interface BoqLine extends BoqRate {
  count:number;
  quantity:number|null;
  amount:number|null;
}
export interface BoqSide {
  elements:BoqElement[];
  lines:BoqLine[];
  total:number|null;
  subtotal:number|null;
  pricedCount:number;
  incomplete:boolean;
}
export interface BoqResult {
  before:BoqSide|null;
  after:BoqSide;
  delta:number|null;
}
export interface BoqVersion {id:string;version:number;fileId:string;fileName:string}
export interface BoqReport extends BoqResult {
  from:BoqVersion|null;
  to:BoqVersion;
  revision:number;
  budget:number|null;
  change:{id:string;number:number;title:string;costVnd:number|null;canLink:boolean}|null;
}
export interface BoqLink {
  id:string;
  changeId:string;
  revision:number;
  createdAt:string;
  createdBy:string;
  before:number;
  after:number;
  delta:number;
  lines:{code:string;name:string;unit:BoqUnit;source:string;price:number;beforeQuantity:number;afterQuantity:number;before:number;after:number;delta:number}[];
}
