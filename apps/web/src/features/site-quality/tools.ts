import type {SiteView,SiteIssue,SiteCommand,SiteEntry,SiteState} from "@sitekeep/shared";
export type SiteTools={
  id:string;pending?:Map<string,string>;view:SiteView;selected:string;
  send:(cmd:SiteCommand)=>Promise<void>;issue:(code:SiteIssue)=>string;status:(state:SiteState)=>string;
  open:(entry:SiteEntry)=>void;
};
