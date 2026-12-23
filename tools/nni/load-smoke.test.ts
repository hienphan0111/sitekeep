import {readFileSync} from "node:fs";
import {afterAll,beforeAll,expect,it,vi} from "vitest";
import {JobQueue} from "../../apps/server/src/jobs/queue.js";
import {bridgeWorld,type BridgeWorld,type Client} from "../../apps/server/test/helpers/bridge-app.js";

const walls=5000,rounds=6;
const originalWall="3vB2YO$MX4xv5uCqZZG05x";
const guid=(n:number)=>"0NNI"+String(n).padStart(18,"0");

// Keep the reference IFC4 wall, its geometry and the slab. Each new wall has its own
// GUID, placement and storey membership. Grid spacing exceeds the shared 5 m profile.
function makeIfc(){
  const sample=readFileSync(new URL("../../apps/server/test/fixtures/sample-wall.ifc",import.meta.url),"utf8");
  const rows:string[]=[],members=["#70","#87"];
  for(let i=1;i<walls;i++){
    const k=101+i*4;
    rows.push(
      `#${k}=IFCCARTESIANPOINT((${6*(i%100)+2.5},${2*Math.floor(i/100)+0.1},0.));`,
      `#${k+1}=IFCAXIS2PLACEMENT3D(#${k},#11,#12);`,
      `#${k+2}=IFCLOCALPLACEMENT(#44,#${k+1});`,
      `#${k+3}=IFCWALL('${guid(i)}',#5,'NNI-Smoke-Wall-${i}',$,$,#${k+2},#66,$,.STANDARD.);`
    );
    members.push("#"+(k+3));
  }
  expect(sample).toContain("(#70,#87),#45");
  return Buffer.from(sample.replace("#100=IFCREL",rows.join("\n")+"\n#100=IFCREL")
    .replace("(#70,#87),#45","("+members.join(",")+"),#45"));
}

let w:BridgeWorld;
beforeAll(async()=>{
  // The fixture uses openDb("memory://"), mkdtemp, LocalStorage and Fastify.inject.
  // Prohibit HTTP fetch even if a developer has enabled external integrations locally.
  vi.stubGlobal("fetch",async()=>{throw Error("No network in this test");});
  w=await bridgeWorld("nnismoke");
  expect(w.handle.kind).toBe("pglite");
});
afterAll(async()=>{
  try{await w?.close();}
  finally{vi.restoreAllMocks();vi.unstubAllGlobals();}
});

type Reply=Awaited<ReturnType<Client["post"]>>;
function ok(r:Reply){
  expect(r.status,String(r.body?.message??r.status)).toBe(200);
  return r.body;
}
async function restrictedProject(){
  const {admin,ids}=w,p="/projects/"+w.A;
  const root=ok(await admin.get(p)).rootFolderId;
  const folder=ok(await admin.get(p+"/folders/"+root+"/contents")).folders[0].id;
  ok(await admin.post(p+"/members",{email:"memberb@nnismoke.test"}));
  const role=ok(await admin.post(p+"/roles",{name:"IFC editor"}));
  ok(await admin.post(p+"/roles/"+role.id+"/members/"+ids.memberA));
  ok(await admin.put(p+"/folders/"+folder+"/permissions",{entries:[
    {subjectType:"user",subjectId:ids.memberA,level:"edit"},
    {subjectType:"user",subjectId:ids.memberB,level:"edit"}
  ]}));
  // Same edit rights on the parent. Membership in the sensitive-file role is the only difference.
  const publicFile=await upload(w.memberB,p+"/folders/"+folder,"control.txt",Buffer.from("public-control"));
  const control=ok(await w.memberB.get(p+"/files/"+publicFile));
  expect(ok(await w.memberB.get(p+"/versions/"+control.latest.id+"/download"))).toBe("public-control");
  const classes=ok(await admin.get(p+"/security-classes"));
  ok(await admin.put(p+"/security-classes",{classes:classes.map((c:{code:string})=>
    c.code==="sensitive"?{...c,allowedRoleIds:[role.id]}:c)}));
  const secret=ok(await admin.post(p+"/folders",{parentId:folder,name:"NNI-private",securityClass:"sensitive"}));
  const path=p+"/folders/"+secret.id;
  return {p,path,publicFile,parent:p+"/folders/"+folder+"/contents"};
}
async function upload(user:Client,path:string,name:string,data:Buffer){
  const r=ok(await user.upload(path+"/files",{},{name,data})).results[0];
  expect(r.fileId,r.error).toBeTruthy();
  return r.fileId as string;
}

const times:number[]=[];
let peak=0,active=0,denied=0;
async function timed<T>(send:()=>Promise<T>){
  const begin=performance.now();
  peak=Math.max(peak,++active);
  try{return await send();}
  finally{
    active--;
    const elapsed=performance.now()-begin;
    times.push(elapsed);
    expect(elapsed,"One injected request exceeded 15 seconds").toBeLessThan(15_000);
  }
}

function hidden(r:Reply,ids:string[],statuses=[404]){
  expect(statuses).toContain(r.status);
  const body=JSON.stringify(r.body);
  for(const value of ["NNI-private",originalWall,guid(walls-1),...ids])expect(body).not.toContain(value);
  if(r.status!==200)denied++;
}

async function raceTimeline(path:string){
  const authors=[w.admin,w.both];
  const tasks=[originalWall,guid(walls-1)].map((g,i)=>({
    code:"Task-"+i,name:"Walls "+i,progress:0,guids:[g],start:"2026-01-01",finish:"2026-01-12",actualStart:null,actualFinish:null
  }));
  const asOf="2026-01-01";
  const race=await Promise.all(authors.map((a,i)=>timed(()=>a.put(path,{revision:0,asOf,tasks:[tasks[i]]}))));
  expect(race.map(r=>r.status).sort()).toEqual([200,409]);
  const winner=race.findIndex(r=>r.status===200),other=1-winner;
  const snapshot=ok(await timed(()=>authors[other].get(path)));
  expect(snapshot.revision).toBe(1);
  expect(snapshot.tasks).toEqual([tasks[winner]]);
  const merged=[...snapshot.tasks,tasks[other]];
  const next=ok(await timed(()=>authors[other].put(path,{asOf,revision:snapshot.revision,tasks:merged})));
  expect(next.revision).toBe(2);
  const stored=ok(await timed(()=>w.memberA.get(path)));
  expect(stored.revision).toBe(2);
  expect(stored.tasks).toEqual(merged);
}

it("loads the IFC and preserves protected versions and optimistic edits under simultaneous requests",async()=>{
  const {p,path,parent,publicFile}=await restrictedProject();
  const {admin,both,memberA,memberB,outsider}=w;
  const model=makeIfc();
  const started=performance.now();
  // bridgeWorld owns its real job queue. Capture only its instance, without replacing its behavior.
  const jobs=vi.spyOn(JobQueue.prototype,"enqueue");
  const file=await timed(()=>upload(memberA,path,"NNI-private.ifc",model));
  const queue=jobs.mock.contexts[0] as JobQueue;
  jobs.mockRestore();
  await queue.drain();
  const meta=ok(await timed(()=>admin.get(p+"/files/"+file)));
  const version=meta.latest.id;
  expect(meta.latest.derivativeStatus).toBe("ready");
  const plan=p+"/timeline/"+version;
  const timeline=ok(await timed(()=>admin.get(plan)));
  const conversionMs=Math.round(performance.now()-started);
  expect(conversionMs,"IFC upload, conversion and index read").toBeLessThan(30_000);
  expect(timeline.elements.some((e:{ifcClass:string})=>e.ifcClass.toUpperCase()==="IFCSLAB")).toBe(true);
  const indexed=new Set(timeline.elements.filter((e:{ifcClass:string})=>e.ifcClass.toUpperCase()==="IFCWALL")
    .map((e:{guid:string})=>e.guid));
  expect(indexed.size).toBe(walls);
  expect(indexed.has(originalWall)).toBe(true);
  for(let i=1;i<walls;i++)if(!indexed.has(guid(i)))throw Error("Missing IFC wall "+i);
  const dl=p+"/versions/"+version+"/download";
  const name="NNI-private.txt",expected=["NNI-private-seed"];
  const txt=await timed(()=>upload(memberA,path,name,Buffer.from(expected[0])));
  const textPath=p+"/files/"+txt,ids=[file,version,txt];
  const traffic=performance.now();
  for(let i=0;i<rounds;i++){
    const a="NNI-private-editor-"+i,b="NNI-private-manager-"+i;
    const [one,two,read,listing,forbidden,download,unknown,planRead]=await Promise.all([
      timed(()=>upload(memberA,path,name,Buffer.from(a))),
      timed(()=>upload(both,path,name,Buffer.from(b))),
      timed(()=>admin.get(textPath)),
      timed(()=>memberB.get(parent)),
      timed(()=>memberB.get(i%2?dl:textPath)),
      timed(()=>memberA.get(dl)),
      timed(()=>outsider.get(dl)),
      timed(()=>memberB.get(plan)),
    ]);
    expect([one,two]).toEqual([txt,txt]);
    const count=ok(read).versions.length;
    expect(count).toBeGreaterThanOrEqual(expected.length);
    expect(count).toBeLessThanOrEqual(expected.length+2);
    expected.push(a,b);
    hidden(listing,ids,[200]);
    expect(listing.body.files.some((f:{id:string})=>f.id===publicFile)).toBe(true);
    hidden(forbidden,ids);
    hidden(unknown,ids,[403,404]);
    hidden(planRead,ids,[403,404]);
    expect(ok(download)===model.toString("utf8"),"IFC bytes must match").toBe(true);
  }
  const trafficMs=Math.round(performance.now()-traffic);
  hidden(await timed(()=>memberB.upload(path+"/files",{},{name,data:Buffer.from("not-allowed")})),ids,[403,404]);
  const stored=ok(await timed(()=>memberA.get(textPath)));
  expect(stored.versions).toHaveLength(expected.length);
  const actual:string[]=[];
  for(const v of stored.versions){
    expect(v.version).toBe(expected.length-actual.length);
    actual.push(ok(await timed(()=>both.get(p+"/versions/"+v.id+"/download"))));
  }
  expect(actual.sort()).toEqual(expected.sort());
  const oldest=p+"/versions/"+stored.versions.at(-1).id+"/download";
  hidden(await timed(()=>memberB.get(oldest)),ids);
  await raceTimeline(plan);
  expect(peak).toBe(8);
  expect(denied).toBe(rounds*3+2);
  times.sort((a,b)=>a-b);
  const percentile=(p:number)=>Math.ceil(times[Math.ceil(times.length*p)-1]);
  console.log("NNI_LOAD "+JSON.stringify({walls,ifcBytes:model.length,indexElements:timeline.elements.length,conversionMs,
    sessions:5,rounds,trafficMs,peak,requests:times.length,denied,verifiedVersions:actual.length,conflicts:1,mergedTasks:2,
    p50ms:percentile(.5),p95ms:percentile(.95),maxMs:percentile(1)}));
});
