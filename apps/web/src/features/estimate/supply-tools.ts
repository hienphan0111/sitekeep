import type {SupplyView,SupplyTotals,SupplyCommand,SupplyIssue,SupplyWarning} from "@sitekeep/shared";

export type SupplyTools={
  id:string;view:SupplyView;totals:SupplyTotals;
  send:(cmd:SupplyCommand)=>Promise<void>;issue:(key:SupplyIssue)=>string;warning:(key:SupplyWarning)=>string;
};
