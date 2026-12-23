import {expect,it} from "vitest";
import type {SiteInspection,SiteNcr,TimelineTask} from "@sitekeep/shared";
import {siteByTask} from "../../src/features/timeline/site-timeline";

const task:TimelineTask={code:"T1",name:"Walls",guids:["Wall"],start:"2026-03-01",finish:"2026-03-10",actualStart:null,actualFinish:null,progress:0};
const plan={revision:3,tasks:[task]};
const link={versionId:"v",task:"T1",guid:"Wall",revision:3};
const ir:SiteInspection={kind:"ir",id:"i",code:"IR01",date:"2026-03-01",location:"A",planId:"p",checks:[],
  title:"Walls",note:"",evidence:{link,photos:[]},authorId:"u",author:"An",updatedAt:"2026-03-01T12:00:00Z",history:[],status:"approved"};
const mir:SiteInspection={...ir,kind:"mir",id:"m",code:"MIR01",material:"Steel",batch:"A",supplier:"Steel",receiptId:null};
const ncr:SiteNcr={...ir,kind:"ncr",id:"n",code:"NCR01",inspectionId:"i",due:"2026-03-02",status:"open",
  assigneeId:"a",priority:"high",evidence:{link:null,photos:[]}};

it("keeps multiple inspections on the same task, counting unresolved findings only",()=>{
  const entries=[ir,mir,ncr,{...ncr,id:"n2",status:"closed" as const},{...ncr,id:"n3",status:"draft" as const}];
  const summary=siteByTask(entries,"v",plan);
  expect(summary).toMatchObject({inspections:2,held:1,ncr:1,stale:0});
  expect(summary.groups).toHaveLength(1);
  expect(summary.groups[0]).toMatchObject({code:"T1",name:"Walls",records:[
    {code:"IR01",state:"held"},{code:"MIR01",state:"accepted"},{code:"NCR01",state:"open",viaInspection:true}
  ]});
  expect(task.progress).toBe(0);
  expect(ir.status).toBe("approved");
});
it("keeps the hold until verification, even when an NCR points to another version",()=>{
  const other={...ncr,status:"remedied" as const,evidence:{link:{...link,versionId:"other"},photos:[]}};
  expect(siteByTask([ir,other],"v",plan)).toMatchObject({inspections:1,held:1,ncr:0});
  expect(siteByTask([ir,other],"other",plan)).toMatchObject({inspections:0,held:0,ncr:1,groups:[{records:[{state:"remedied"}]}]});
  expect(siteByTask([ir,{...other,status:"closed"}],"v",plan)).toMatchObject({held:0,ncr:0,groups:[{records:[{state:"accepted"}]}]});
});
it("detects past revisions, reassigned case-sensitive GUIDs and removed tasks without reassigning records",()=>{
  const read=(tasks:TimelineTask[],revision=3)=>siteByTask([ir],"v",{tasks,revision});
  expect(read([task],4)).toMatchObject({stale:1,groups:[{code:"T1",records:[{problem:"revision"}]}]});
  expect(read([{...task,guids:["wall"]},{...task,code:"T2"}])).toMatchObject({stale:1,groups:[{code:"T1",records:[{problem:"guid"}]}]});
  expect(read([])).toMatchObject({stale:1,groups:[{code:"T1",records:[{problem:"task"}]}]});
});
it("ignores model-only links and other IFC versions and supports links without a GUID",()=>{
  expect(siteByTask([ir],"other",plan).groups).toEqual([]);
  expect(siteByTask([{...ir,evidence:{link:{...link,task:""},photos:[]}}],"v",plan).groups).toEqual([]);
  expect(siteByTask([{...ir,status:"submitted",evidence:{link:{...link,guid:""},photos:[]}}],"v",plan))
    .toMatchObject({inspections:1,held:0,stale:0,groups:[{records:[{state:"pending"}]}]});
});
