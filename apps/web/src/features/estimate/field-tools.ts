import type {ExecutionView,FieldCommand,FieldIssue} from "@sitekeep/shared";
export type FieldTools={
  view:ExecutionView;
  send:(command:FieldCommand)=>Promise<void>;
  issue:(code:FieldIssue)=>string;
};
