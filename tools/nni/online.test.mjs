// Test against an isolated PGlite instance. Nothing is sent to the VPS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "./online.mjs";

test("requires an explicit action, QA code and key file for writes", async () => {
  for (const args of [["--token-file", "unused"], ["--fill-test", "REAL"], ["--create-test"],
    ["--fill-test", "QA529B6F40", "--create-test", "--token-file", "unused"],
    ["--local-port", "80@example.com"]]) await assert.rejects(run(args), /Tham số/);
});

test("read-only checks, restricted project, IFC versions, 5D, QA and local review", { timeout: 180000 }, async t => {
  const data = mkdtempSync(join(tmpdir(), "nni-online-"));
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  const admin = { email:"test@nni.invalid", password:"Qa1!"+randomBytes(24).toString("hex") };
  const env = Object.fromEntries(["PATH","Path","SystemRoot","TEMP","TMP","HOME","USERPROFILE","WINDIR","LANG"]
    .map(k => [k, process.env[k]]));
  const app = spawn(process.execPath, ["dist/index.js"], {
    cwd: new URL("../../apps/server/", import.meta.url), windowsHide:true, stdio:"ignore",
    env:{...env, HOST:"127.0.0.1", PORT:port, DATA_DIR:data, CDE_STORAGE:"local", CDE_DEFAULT_LANGUAGE:"vi",
      ADMIN_EMAIL:admin.email, ADMIN_PASSWORD:admin.password, ADMIN_MUST_CHANGE_PASSWORD:"0",
      CDE_SECRET_KEY:randomBytes(32).toString("hex")},
  });
  t.after(async () => {
    if (app.exitCode === null && !app.signalCode) {
      const stopped = once(app, "close");
      app.kill();
      await stopped;
    }
    rmSync(data, {recursive:true, force:true, maxRetries:3});
  });
  const root = "http://127.0.0.1:"+port+"/api/v1";
  for(let i=0; i<180; i++) {
    assert.equal(app.exitCode, null, "Server did not start. Run npm run build first.");
    if (await fetch(root+"/health").then(r=>r.ok, ()=>false)) break;
    await sleep(400);
  }
  const local = ["--local-port", port];
  assert.equal((await run(local)).mode, "read");
  const login = await fetch(root+"/auth/login", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(admin)});
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().find(s=>s.startsWith("cde_session=")).split(";")[0];
  async function api(path, body, method=body?"POST":"GET") {
    const res = await fetch(root+path, {method, headers:{cookie, ...(body && !(body instanceof FormData)?{"Content-Type":"application/json"}:{})}, body:body instanceof FormData?body:JSON.stringify(body)});
    assert.equal(res.status, 200, path+" HTTP "+res.status);
    if (path.endsWith("/download")) return Buffer.from(await res.arrayBuffer());
    return res.json();
  }
  assert.deepEqual(await api("/projects"), []);
  await api("/admin/settings/mcp", {allowWriteTokens:true}, "PUT");
  const code="QA529B6F40";
  const project=await api("/projects/from-template", {code, name:"NNI-CDE QA "+code, templateId:"iso19650-vi", language:"vi", slotCompanies:{}});
  const keyFile=join(data,"scoped.txt");
  async function key(projectIds) {
    const {token}=await api("/auth/tokens", {name:"QA",scope:"write",projectIds,expiresInDays:1});
    writeFileSync(keyFile,token,{mode:0o600});
  }
  await key([project.id]);
  const create=[...local,"--create-test","--token-file",keyFile];
  await assert.rejects(run(create), /HTTP 403/);
  const scoped=[...local,"--fill-test",code,"--token-file",keyFile];
  const result=await run(scoped);
  assert.equal(result.code, code);
  const p="/projects/"+project.id;
  assert.deepEqual(await api(p+"/reviews"), []);
  const record=await api(p+"/reviews", result.preview);
  assert.equal(record.files[0].version, 1);
  assert.equal(record.files[0].fileVersionId, result.preview.versionIds[0]);
  const approved=await api(p+"/reviews/"+record.id+"/submit",{
    files:[{reviewFileId:record.files[0].id,outcome:"approved"}],
  });
  assert.equal(approved.status,"completed");
  assert.equal(approved.files[0].copyError,null);
  const shared=await api(p+"/folders/"+result.preview.targetFolderId+"/contents");
  assert.equal(shared.files[0].latest.id,approved.files[0].copiedVersionId);
  assert.deepEqual(await api(p+"/versions/"+shared.files[0].latest.id+"/download"),
    await api(p+"/versions/"+result.preview.versionIds[0]+"/download"));

  const localApi=(path,body,method)=>api(p+path,body,method);
  const date=new Date().toISOString().slice(0,10);
  assert.equal(result.estimates,403);
  assert.equal(result.siteQuality,403);
  await estimates(localApi,date);
  await site(localApi,date,(await localApi("/site-quality")).userId,result.latestId);
  assert.equal((await api(p+"/estimates")).prices.length,4);
  assert.equal((await api(p+"/site-quality")).entries.length,1);
  await assert.rejects(run(scoped), /đã có dữ liệu/);
  await key(null);
  const generated=await run(create);
  assert.notEqual(generated.code,code);
  assert.equal((await api("/projects")).length,2);
});

// Only this isolated session may submit a review, record sample prices and create a draft NCR.
async function estimates(api,date) {
  const {utils,write}=await import("xlsx");
  const prices=[
    ["VT","Cát mẫu","m³","material",100000],
    ["TB","Thiết bị mẫu","cái","equipment",1500000],
    ["NC","Nhân công mẫu","công","labor",300000],
    ["CM","Ca máy mẫu","ca","machine",500000],
  ];
  const sheet="Báo giá";
  const table=[["Mã","Tên","Đơn vị","Đơn giá"],...prices.slice(0,2).map(([code,name,unit,,price])=>[code,name,unit,price])];
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet(table),sheet);
  const bytes=write(book,{type:"buffer",bookType:"xlsx"});
  const data=new FormData();
  data.set("file",new Blob([bytes]),"Báo giá mẫu QA.xlsx");
  const q=await api("/estimates/quotes",data);
  const quoteId=q.versionId;
  assert.ok(q.version===1 && (await api("/versions/"+quoteId+"/download")).equals(bytes), "Không khôi phục đúng báo giá Excel.");
  const rows=prices.map(([code,name,unit,kind,price],i)=>({
    id:randomUUID(),code,name,unit,kind,price,date,freight:0,note:"Dữ liệu kiểm thử",
    ...(i<2 ? {source:"quote",supplier:"NCC mẫu",versionId:quoteId,sheet,row:i+2}
      : {source:"norm",supplier:"",versionId:null,sheet:"",row:0}),
  }));
  const group={id:randomUUID(),name:"Hạng mục mẫu",overhead:0,other:0,profit:0,vat:0,temporary:0,reference:null,versionId:null};
  const work={id:randomUUID(),code:"CV01",name:"Công tác mẫu",group:group.id,unit:"bộ",quantity:2,row:0,
    parts:rows.map(r=>({input:r.id,usage:1,factor:1})),extra:{material:0,equipment:0,labor:0,machine:0}};
  await api("/estimates",{revision:0,editors:[],prices:rows,groups:[group],works:[work]},"PUT");
  const saved=await api("/estimates");
  assert.ok(saved.revision===1 && saved.prices.length===4 && rows.every(r=>saved.prices.some(p=>
    p.id===r.id && p.price===r.price && p.versionId===r.versionId && p.kind===r.kind)) &&
    saved.works[0]?.parts.length===4, "Bảng dự toán 5D không khớp.");
}

async function site(api,date,who,versionId) {
  const guid="3vB2YO$MX4xv5uCqZZG0A1";
  const link={versionId,guid,task:"QA01",revision:1};
  const payload={kind:"ncr",inspectionId:null,location:"Tầng mẫu",priority:"normal",date,code:"NCR-QA",note:"Dữ liệu thử",
    due:date,title:"Kiểm tra liên kết IFC",assigneeId:who,evidence:{link,photos:[]}};
  await api("/site-quality",{action:"save",revision:0,payload});
  const {entries,revision}=await api("/site-quality");
  const entry=entries[0];
  assert.ok(entries.length===1 && entry.status==="draft" && entry.evidence.link?.versionId===versionId &&
    entry.evidence.link.guid===guid && entry.evidence.link.task==="QA01", "Không xác nhận được liên kết QA/QC.");
  const opened=await api("/site-quality",{action:"submit",revision,id:entry.id});
  assert.equal(opened.entries[0].status,"open");
}
