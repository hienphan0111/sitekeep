import { it, expect } from "vitest";
import type { QualityHistory } from "@sitekeep/shared";
import { unitMetrics } from "../../src/features/coordination/quality-history";

const row:QualityHistory = { fileId:"file",fileName:"A",versionId:"v2",version:2,current:true,companyId:"team",
  base:1,revision:2,score:80,count:4,fixed:2,remaining:1,uncertain:1,added:3,automatic:true,incomplete:false,createdAt:"" };
it("uses only the latest current run of each model with the active policy and weights fixes by finding",()=>{
  const entries = [row,{...row,score:25},{...row,score:30,fileId:"c",revision:1},
    {...row,version:1,current:false},{...row,fileId:"b",score:90,remaining:0,uncertain:0}];
  expect(unitMetrics(entries,2)).toEqual([{companyId:"team",models:2,score:85,count:8,fixed:4,remaining:1,uncertain:1,percent:66.7}]);
});
it("does not award fixes where the report is partial or has no comparison",()=>{
  const [team]=unitMetrics([{...row,incomplete:true},{...row,base:null,fileId:"b"}],2);
  expect(team).toMatchObject({models:2,percent:null,fixed:0});
});
