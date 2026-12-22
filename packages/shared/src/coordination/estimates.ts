export type CostKind="material"|"equipment"|"labor"|"machine";

export interface InputPrice {
  machine?:MachineShift;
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

export type EstimateData={norms?:EstimateNorm[];prices:InputPrice[]; groups:EstimateGroup[]; works:EstimateWork[]};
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

export interface MachineShift {
  cost:number; shifts:number; salvageThreshold:number; salvage:number;
  depreciation:number; repair:number; other:number;
  fuel:string; fuelUnit:string; usage:number; fuelPrice:number; factor:number; operators:number; wage:number;
}
export interface EstimateNorm {
  id:string;
  discipline:"building"|"mep";
  code:string;
  name:string;
  unit:string;
  reference:string;
  ifcClasses:string[];
  parts:EstimateWork["parts"];
  extra:EstimateWork["extra"];
}
export type PriceEvent={revision:number;changedAt:string;event:"added"|"updated"|"removed";price:InputPrice};
export type CostStage="estimate"|"tender"|"contract"|"settlement";
export type CostLine={id:string;group:string;code:string;name:string;unit:string;quantity:number;rate:number};
export type CostScope={id:string;name:string;overhead:number;other:number;profit:number;vat:number;temporary:number};
export interface CostContent {
  executionRevision?:number;
  lines:CostLine[];
  scopes:CostScope[];
  adjustment:number;
  note:string;
  party:string;
  date:string;
}
export interface CostRecord {
  id:string;
  stage:CostStage;
  number:number;
  parentId:string|null;
  bookRevision:number;
  revision:number;
  total:number;
  title:string;
  content:CostContent;
  updatedAt:string;
  updatedBy:string;
  finalizedAt:string|null;
  finalizedBy:string|null;
}
export type CostSummary=Omit<CostRecord,"content">&{party:string;date:string};
