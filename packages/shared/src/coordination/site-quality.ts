export type SiteLink={versionId:string;guid:string;task:string;revision:number};
export type SiteEvidence={link:SiteLink|null;photos:string[]};
export type SitePriority="normal"|"high"|"critical";
export type SiteResult="pending"|"pass"|"fail"|"na";
export type SiteCheck={label:string;result:SiteResult;note:string};
export type SitePayload=(
  | {kind:"itp";activity:string;standard:string;point:"hold"|"witness"|"review";criteria:string[]}
  | {kind:"ir";planId:string;location:string;checks:SiteCheck[];evidence:SiteEvidence}
  | {kind:"mir";planId:string;location:string;checks:SiteCheck[];evidence:SiteEvidence;
      material:string;batch:string;supplier:string;receiptId:string|null}
  | {kind:"ncr";inspectionId:string|null;location:string;priority:SitePriority;assigneeId:string;due:string;evidence:SiteEvidence}
) & {code:string;title:string;date:string;note:string};

export type SiteState="draft"|"submitted"|"returned"|"approved"|"open"|"remedied"|"closed";
export type SiteCommand=
 | {action:"save";id?:string;payload:SitePayload}
 | {action:"submit";id:string}
 | {action:"approve";id:string;note:string}
 | {action:"return";id:string;note:string}
 | {action:"remedy";id:string;note:string;photos:string[]}
 | {action:"close";id:string;note:string}
 | {action:"reopen";id:string;note:string};
export type SiteEvent={checks?:SiteCheck[];action:SiteCommand["action"];at:string;by:string;userId:string;note:string;photos:string[]};
export type SiteEntry=SitePayload & {
  id:string;status:SiteState;author:string;authorId:string;updatedAt:string;history:SiteEvent[];
};
export type SiteInspection=Extract<SiteEntry,{kind:"ir"|"mir"}>;
export type SiteNcr=Extract<SiteEntry,{kind:"ncr"}>;
export type SitePlan=Extract<SiteEntry,{kind:"itp"}>;
export type SiteMember={id:string;name:string};
export type SiteData={entries:SiteEntry[];editors:string[]};
export type SiteView=SiteData & {
  userId:string;revision:number;admin:boolean;editor:boolean;candidates?:SiteMember[];members:SiteMember[];costAccess:boolean;
};
export type SiteIssue="permission"|"notFound"|"invalid"|"date"|"duplicate"|"closed"|"plan"|"checklist"|"incomplete"|"failed"|"ncrActive"|"reason"|"assignee"|"model"|"photo"|"receipt"|"stale"|"limit";
export type SiteReceipt={id:string;code:string;material:string;supplier:string;date:string;quantity:number;unit:string;warehouse:string};
export type SiteRef={id:string;kind:"ir"|"mir";code:string;title:string;date:string;accepted:boolean};

export type SiteAction=Pick<SiteEntry,"id"|"kind"|"code"|"title"|"status">&{due:string|null};
export type SiteOverview={
  quality:{open:number;waiting:number;accepted:number;actions:SiteAction[]}|null;
  cost:{drafts:number;contracts:number;procurement:number;blocked:{id:string;number:number;count:number}[]|null}|null;
};
