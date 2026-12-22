// Start and tear down an isolated project. Build the image separately before running this check.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:https";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const hex=n=>randomBytes(n).toString("hex");
const project="nni-local-test-"+hex(6);
const base=mkdtempSync(join(tmpdir(),"nni-https-"));
const env={...process.env,ADMIN_EMAIL:"admin@nni.test",ADMIN_PASSWORD:"Qa!7"+hex(18),
  POSTGRES_PASSWORD:hex(24),CDE_SECRET_KEY:hex(32),NNI_BACKUPS:base.replaceAll("\\","/"),
  NNI_IMAGE:process.env.NNI_IMAGE||"nni-cde:community"};
const stack=name=>(...args)=>execFileSync("docker",["compose","-p",name,"-f","docker-compose.nni.yml",...args],
  {encoding:"utf8",env,timeout:180000,windowsHide:true,stdio:["ignore","pipe","pipe"]}).trim();
const compose=stack(project);
const recover=stack(project+'-recovered');
function check(ca) {
  return new Promise((resolve,reject)=>{
    const req=get({host:"127.0.0.1",port:9443,servername:"localhost",headers:{Host:"localhost:9443"},
      ca,path:"/api/v1/app-info",timeout:5000},r=>{
      let body="";
      r.on("data",chunk=>body+=chunk);
      r.on("end",()=>r.statusCode===200?resolve(body):reject(Error("HTTP "+r.statusCode)));
      r.on("error",reject);
    });
    req.on("timeout",()=>req.destroy(Error("HTTPS timeout")));
    req.on("error",reject);
  });
}
try {
  compose("config","--quiet");
  compose("up","-d","--no-build");
  assert.equal(compose("port","proxy","443"),"127.0.0.1:9443");
  let info;
  for(let i=0;i<60;i++) {
    try {
      const ca=compose("exec","-T","proxy","cat","/data/caddy/pki/authorities/local/root.crt");
      info=JSON.parse(await check(ca));
      break;
    } catch(e) { if(i===59)throw e; await sleep(1000); }
  }
  assert.equal(info.product,"NNI-CDE");
  console.log("HTTPS localhost:9443",info.product,info.edition);
  let snapshot;
  for(let i=0;i<45;i++) {
    snapshot=readdirSync(base).find(name=>/^\d{8}T\d{6}Z$/.test(name));
    if(snapshot)break;
    await sleep(1000);
  }
  assert(snapshot,"Backup was not scheduled");
  for(const f of ["storage.tar","db.dump","SHA256SUMS"])assert(statSync(join(base,snapshot,f)).size>0);
  console.log("Scheduled backup ready",snapshot);
  try {
    recover("up","-d","--wait","db");
    recover("run","--rm","--no-deps","app","true");
    recover("run","--rm","--no-deps","restore",snapshot);
    recover("up","-d","--no-build","--wait","app");
    recover("exec","-T","app","sh","-ec","test -w /data && test -w /data/storage");
    console.log("Recovered app healthy. Data and storage writable.");
  } finally {
    recover("down","--volumes");
  }
} finally {
  compose("down","--volumes");
  rmSync(base,{recursive:true,force:true,maxRetries:3});
}
