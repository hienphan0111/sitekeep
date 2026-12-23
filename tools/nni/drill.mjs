// A throwaway loopback-only PostgreSQL deployment. No connection to the operator's database.
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const db="nni-drill-"+randomBytes(6).toString("hex");
const base=mkdtempSync(join(tmpdir(),"nni-drill-"));
const pass=randomBytes(24).toString("hex");
const auth={email:"owner@nni.test",password:"T9!"+randomBytes(20).toString("hex")};
const secret=randomBytes(32).toString("hex");
const stats={};
for(const part of ["data","restore","backups"])mkdirSync(join(base,part));
function docker(...args){
  return execFileSync("docker",args,{encoding:"utf8",windowsHide:true,timeout:90000,
    env:{...process.env,POSTGRES_PASSWORD:pass},stdio:["ignore","pipe","pipe"]}).trim();
}
const exec=(...cmd)=>docker("exec",db,...cmd);
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
let app, url, pgport, created=false;

async function stop(){
  if(app && app.exitCode===null && !app.signalCode){
    const closed=once(app,"close"); app.kill(); await closed;
  }
}
async function launch(database,folder) {
  const listener=createServer().listen(0,"127.0.0.1");
  await once(listener,"listening");
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  url="http://127.0.0.1:"+port;
  const env=Object.fromEntries(["PATH","Path","SystemRoot","TEMP","TMP","HOME","USERPROFILE","LOCALAPPDATA","APPDATA","WINDIR","LANG"].map(k=>[k,process.env[k]]));
  app=spawn(process.execPath,["dist/index.js"],{cwd:resolve("apps/server"),windowsHide:true,
    env:{...env,HOST:"127.0.0.1",PORT:String(port),DATA_DIR:join(base,folder),CDE_STORAGE:"local",CDE_DEFAULT_LANGUAGE:"vi",
      DATABASE_URL:"postgres://cde:"+pass+"@127.0.0.1:"+pgport+"/"+database,CDE_SECRET_KEY:secret,
      ...(database==="cde"?{ADMIN_EMAIL:auth.email,ADMIN_PASSWORD:auth.password,ADMIN_MUST_CHANGE_PASSWORD:"0"}:{})},
    stdio:["ignore","ignore","pipe"]});
  let last="";
  app.stderr.on("data",b=>last=(last+b.toString()).slice(-1200));
  for(let i=0;i<240;i++){
    if(app.exitCode!==null)throw Error("Startup: "+last.replaceAll(pass,"***").replaceAll(secret,"***").replaceAll(auth.password,"***"));
    try {if((await fetch(url+"/api/v1/app-info")).ok)return;}catch{}
    await sleep(500);
  }
  throw Error("Server not ready");
}

async function login(credentials){
  const res=await fetch(url+"/api/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(credentials)});
  if(!res.ok)throw Error("Login "+res.status);
  const cookie=res.headers.getSetCookie().find(v=>v.startsWith("cde_session="))?.split(";")[0];
  assert(cookie);
  return async (path,body,method=body?"POST":"GET")=>{
    const raw=body instanceof FormData;
    const r=await fetch(url+"/api/v1"+path,{method,headers:{cookie,...(body&&!raw?{"content-type":"application/json"}:{})},
      body:raw?body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
    if(!r.ok)throw Error(path+" "+r.status+" "+(await r.text()).slice(0,190));
    return path.endsWith("/download")||path.includes("/site-quality/photos/")?Buffer.from(await r.arrayBuffer()):r.json();
  };
}

// Exercise the same project over HTTP, with a public demo screenshot as the
// attachment. No user files or real project records are read by this drill.
async function capture(api,P,versionId){
  const base=P+"/site-quality";
  const date="2026-01-01",note="Internal restore test";
  const who=await api(base);
  const image=readFileSync("docs/images/issues-bcf.jpg");
  const id=randomUUID(),dataUrl="data:image/jpeg;base64,"+image.toString("base64");
  const evidence={link:{versionId,revision:0,guid:"1"+"0".repeat(21),task:""},photos:[id]};
  const draft=await api(base,{action:"save",revision:who.revision,attachments:[{id,dataUrl}],
    payload:{kind:"ncr",inspectionId:null,location:"Lab",priority:"high",date,code:"NCR-01",note,
      due:"2026-01-03",title:"QA recovery",assigneeId:who.userId,evidence}});
  const record=await api(base,{action:"submit",revision:draft.revision,id:draft.entries[0].id});
  assert.equal(record.entries[0].status,"open");
  const input={id:randomUUID(),code:"M",name:"Test",unit:"m",kind:"material",price:100,freight:0,
    supplier:"",source:"manual",versionId:null,date:"",note:"",sheet:"",row:0};
  const cost=P+"/estimates";
  await api(cost,{revision:0,editors:[],prices:[input],groups:[],works:[]},"PUT");
  const expected=await api(cost);
  return async restored=>{
    const checked=await restored(base);
    assert.deepEqual(checked.entries,record.entries);
    assert.equal(checked.revision,record.revision);
    assert.equal(digest(await restored(base+"/photos/"+id)),digest(image));
    assert.deepEqual((await restored(cost)).prices,expected.prices);
    stats.recoveredSite={ncr:checked.entries.length,history:checked.entries[0].history.length,
      photoBytes:image.length,prices:expected.prices.length};
  };
}

function fixture(count){
  const src=readFileSync("apps/server/test/fixtures/coord-arch.ifc","utf8");
  const lines=[], ids=[];
  for(let i=0;i<count;i++){
    const id=1000+4*i, guid="1"+String(i).padStart(21,"0");
    lines.push("#"+id+"=IFCCARTESIANPOINT(( "+(i%100)*7+"., "+Math.floor(i/100)*7+"., 0.));",
      "#"+(id+1)+"=IFCAXIS2PLACEMENT3D(#"+id+",#11,#12);",
      "#"+(id+2)+"=IFCLOCALPLACEMENT(#44,#"+(id+1)+");",
      "#"+(id+3)+"=IFCWALL('"+guid+"',#5,'TEST-"+i+"',$,$,#"+(id+2)+",#103,$,.STANDARD.);");
    ids.push("#"+(id+3));
  }
  return Buffer.from(src.replace("#140=",lines.join("\n")+"\n#140=").replace("#107,#117,#127)","#107,#117,#127,"+ids.join(",")+")"));
}
async function run(){
  docker("run","--rm","-d","--name",db,"-p","127.0.0.1::5432","-e","POSTGRES_USER=cde","-e","POSTGRES_DB=cde","-e","POSTGRES_PASSWORD",
    "-e","PGUSER=cde","-e","PGDATABASE=cde","-v",resolve("tools/nni/backup.sh")+":/ops/backup.sh:ro",
    "-v",join(base,"data")+":/data:ro","-v",join(base,"restore")+":/restore","-v",join(base,"backups")+":/backups","postgres:17-alpine");
  created=true;
  pgport=docker("port",db,"5432/tcp").split(":").pop();
  for(let i=0;i<60;i++){
    try {exec("pg_isready","-h","127.0.0.1","-U","cde");break;}catch{await sleep(500);}
  }
  await launch("cde","data");
  const api=await login(auth);
  const project=await api("/projects/from-template",{code:"LAB1",name:"NNI local drill",templateId:"iso19650-vi",language:"vi",slotCompanies:{}});
  const P="/projects/"+project.id;
  const [{rootFolderId}]=await api("/projects");
  const browse=id=>api(P+"/folders/"+id+"/contents");
  const wip=(await browse(rootFolderId)).folders.find(f=>f.state==="wip");
  const folder=(await browse(wip.id)).folders.find(f=>f.name.includes("thiết kế"));
  const people=[];
  for(let i=0;i<5;i++){
    const member={email:"demo"+i+"@nni.test",password:"T9!"+randomBytes(20).toString("hex")};
    await api("/users",{...member,name:"NNI "+i});
    await api(P+"/members",{email:member.email});
    people.push(await login(member));
  }
  const times=[];
  await Promise.all(people.map(async get=>{
    for(let i=0;i<20;i++){
      const start=performance.now();
      const response=await get([P,P+"/reviews",P+"/folders/"+rootFolderId+"/contents",P+"/search?q=LAB1"][i%4]);
      assert(response);
      times.push(performance.now()-start);
    }
  }));
  times.sort((a,b)=>a-b);
  stats.load={users:people.length,requests:times.length,p95ms:Math.round(times[Math.ceil(times.length*.95)-1])};
  console.log("Load",stats.load);
  const name="LAB1-TK-ZZ-01-M3-A-0001.ifc";
  const versions=[];
  for(const count of [20,5000]){
    const data=fixture(count);
    const form=new FormData();
    form.append("expectedVersionId",versions.at(-1)?.id??"new");
    form.append("file",new Blob([data]),name);
    const start=Date.now();
    const uploaded=await api(P+"/folders/"+folder.id+"/files",form);
    const path=P+"/files/"+uploaded.results[0].fileId;
    let f;
    for(let i=0;i<180;i++){
      f=await api(path);
      if(!["pending","processing"].includes(f.latest.derivativeStatus))break;
      await sleep(1000);
    }
    const v=f.latest;
    console.log("IFC",v.version,v.derivativeStatus,v.ifcSummary?.elementCount,v.derivativeError?.slice(0,120)??"");
    assert.equal(v.derivativeStatus,"ready");
    assert(v.ifcSummary.elementCount>=count);
    assert.equal(v.sha256,digest(data));
    versions.push({id:v.id,sha256:v.sha256});
    stats["v"+v.version]={bytes:data.length,elements:v.ifcSummary.elementCount,elapsedMs:Date.now()-start};
  }
  const verifyRecords=await capture(api,P,versions.at(-1).id);
  await stop();
  const id=exec("sh","/ops/backup.sh","once");
  assert.match(id,/^\d{8}T\d{6}Z$/);
  assert.throws(()=>exec("sh","/ops/backup.sh","restore",id),/Refusing a nonempty database/);
  const archive="/backups/"+id+"/storage.tar";
  exec("cp",archive,archive+".original");
  exec("sh","-c",'echo damaged >> "$1"',"sh",archive);
  assert.throws(()=>exec("sh","/ops/backup.sh","restore",id),/checksum|FAILED|match/i);
  exec("mv",archive+".original",archive);
  exec("createdb","-U","cde","recovered");
  docker("exec","-e","PGDATABASE=recovered",db,"sh","/ops/backup.sh","restore",id);
  assert.throws(()=>exec("sh","/ops/backup.sh","restore",id),/Destination already in use/);
  await launch("recovered","restore");
  const restored=await login(auth);
  for(const v of versions)assert.equal(digest(await restored(P+"/versions/"+v.id+"/download")),v.sha256);
  await verifyRecords(restored);
  stats.recoveredVersions=versions.length;
  console.log(JSON.stringify(stats));
}
try {await run();} finally {
  await stop();
  if(created)docker("stop","-t","5",db);
  rmSync(base,{recursive:true,force:true,maxRetries:3});
}
