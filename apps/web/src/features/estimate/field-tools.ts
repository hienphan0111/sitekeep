import type {ExecutionView,FieldCommand,FieldIssue,SiteRef} from "@sitekeep/shared";
export type InspectionSource={
  projectId:string;
  refs:SiteRef[]|null;
  failed:boolean;
  refresh:()=>void;
};
export type FieldTools={
  view:ExecutionView;
  site:InspectionSource;
  send:(command:FieldCommand)=>Promise<void>;
  issue:(code:FieldIssue)=>string;
};
