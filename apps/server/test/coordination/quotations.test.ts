import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { utils, write } from "xlsx";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { estimateBooks, folders, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { context } from "../../src/coordination/routes/coordination.js";
import { requireQuoteVersions } from "../../src/coordination/quotation-access.js";

let app:FastifyInstance, handle:DbHandle, dataDir:string;
const password="Test-admin-1234";
const prefix="/api/v1";

async function client(email:string) {
  const login=await app.inject({method:"POST",url:prefix+"/auth/login",payload:{email,password}});
  expect(login.statusCode,login.body).toBe(200);
  const cookie="cde_session="+login.cookies.find(c=>c.name==="cde_session")!.value;
  const get=(url:string)=>app.inject({url:prefix+url,headers:{cookie}});
  const post=(url:string,payload:object)=>app.inject({method:"POST",url:prefix+url,headers:{cookie},payload});
  const put=(url:string,payload:object)=>app.inject({method:"PUT",url:prefix+url,headers:{cookie},payload});
  async function upload(url:string,name:string,data:Buffer|string) {
    const form=new FormData();
    form.append("file",new Blob([typeof data==="string" ? data : new Uint8Array(data)]),name);
    const request=new Request("http://localhost",{method:"POST",body:form});
    return app.inject({method:"POST",url:prefix+url,payload:Buffer.from(await request.arrayBuffer()),
      headers:{cookie,"content-type":request.headers.get("content-type")!}});
  }
  return {get,post,put,upload};
}

let admin:Awaited<ReturnType<typeof client>>;
beforeAll(async()=>{
  dataDir=mkdtempSync(path.join(os.tmpdir(),"nni-quote-"));
  handle=await openDb("memory://");
  const storage=new LocalStorage(dataDir);
  app=await buildApp({db:handle.db,storage,jobs:new JobQueue(handle.db,storage)});
  await handle.db.insert(users).values({email:"admin@quote.test",name:"Admin",passwordHash:await hashPassword(password),isAdmin:true});
  admin=await client("admin@quote.test");
});
afterAll(async()=>{
  await app.close();
  await handle.close();
  rmSync(dataDir,{recursive:true,force:true});
});

function excel(bookType:"xls"|"xlsx") {
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet([["Tên","Đơn giá"],["Cát",100000]]),"Báo giá");
  return write(book,{type:"buffer",bookType}) as Buffer;
}

it("archives PDF and Excel in one private project folder, even with inherited root access and no IFC",async()=>{
  const project=(await admin.post("/projects",{code:"BAOGIA",name:"BIM 5D"})).json();
  const p="/projects/"+project.id, endpoint=p+"/estimates/quotes";
  const people=[];
  for (const name of ["member","estimator"]) {
    const email=name+"@quote.test";
    const user=(await admin.post("/users",{email,name,password})).json();
    expect((await admin.post(p+"/members",{email})).statusCode).toBe(200);
    people.push(user.id as string);
  }
  const member=await client("member@quote.test"), estimator=await client("estimator@quote.test");
  const grant=await admin.put(p+"/folders/"+project.rootFolderId+"/permissions",
    {entries:people.map(subjectId=>({subjectType:"user",subjectId,level:"view_download"}))});
  expect(grant.statusCode,grant.body).toBe(200);
  expect((await member.get(endpoint)).statusCode).toBe(403);
  expect((await member.upload(endpoint,"x.pdf","%PDF-1.5 sample")).statusCode).toBe(403);
  expect((await admin.get(endpoint)).json()).toEqual([]);
  expect((await admin.upload(endpoint,"x.pdf","wrong")).statusCode).toBe(400);
  expect((await admin.upload(endpoint,"x.xlsx","not a workbook")).statusCode).toBe(400);
  expect((await admin.upload(endpoint,"x.html","%PDF-1.5 sample")).statusCode).toBe(400);
  await handle.db.insert(estimateBooks).values({projectId:project.id,editors:[people[1]!]});
  const filename="Báo giá ống nước.pdf", bytes="%PDF-1.7 example quote";
  const uploaded=await estimator.upload(endpoint,filename,bytes);
  expect(uploaded.statusCode,uploaded.body).toBe(200);
  const q=uploaded.json();
  expect(q).toMatchObject({fileName:filename,version:1});
  const rows=await handle.db.select().from(folders).where(eq(folders.projectId,project.id));
  const folder=rows.find(f=>f.id===q.folderId)!;
  expect(folder.name).toBe("Báo giá");
  expect(rows.find(f=>f.id===folder.parentId)).toMatchObject({name:"Dự toán",parentId:project.rootFolderId});
  const download=p+"/versions/"+q.versionId+"/download";
  expect((await estimator.get(download)).body).toBe(bytes);
  expect((await admin.get(download)).body).toBe(bytes);
  expect((await member.get(download)).statusCode).toBe(404);
  expect((await member.get(p+"/files/"+q.fileId)).statusCode).toBe(404);
  expect((await member.get(p+"/folders/"+q.folderId+"/contents")).statusCode).toBe(404);
  expect((await admin.post(p+"/shares",{versionIds:[q.versionId],title:"Quote"})).statusCode).toBe(403);
  expect((await admin.upload(endpoint,filename,bytes)).json()).toEqual(q);
  const second=(await admin.upload(endpoint,filename,bytes+" v2")).json();
  expect(second).toMatchObject({fileId:q.fileId,version:2});
  expect((await estimator.get(endpoint)).json()).toEqual([second,q]);
  for (const ext of ["xls","xlsx"] as const) {
    const file="Thiết bị."+ext, body=excel(ext);
    const imported=await estimator.upload(endpoint,file,body);
    expect(imported.statusCode,imported.body).toBe(200);
    expect(imported.json()).toMatchObject({folderId:q.folderId,fileName:file,version:1});
    expect((await estimator.get(p+"/versions/"+imported.json().versionId+"/download")).rawPayload.equals(body)).toBe(true);
  }
  const db=handle.db;
  const account=(await db.select().from(users).where(eq(users.id,people[1]!)))[0]!;
  const ctx=await context(db,project.id,account);
  await requireQuoteVersions(db,ctx,[q.versionId,q.versionId,second.versionId]);
  await expect(requireQuoteVersions(db,ctx,[q.fileId])).rejects.toMatchObject({status:404});
  const other=(await admin.post("/projects",{code:"OTHER",name:"Other"})).json();
  const foreign=(await admin.upload("/projects/"+other.id+"/estimates/quotes","supplier.pdf",bytes)).json();
  await expect(requireQuoteVersions(db,ctx,[foreign.versionId])).rejects.toMatchObject({status:404});
  await db.update(estimateBooks).set({editors:[]}).where(eq(estimateBooks.projectId,project.id));
  expect((await estimator.get(endpoint)).statusCode).toBe(403);
  expect((await estimator.get(download)).statusCode).toBe(404);
  expect((await admin.get(endpoint)).json()).toHaveLength(4);
});

it("does not appropriate an existing folder, its documents or access grants",async()=>{
  const project=(await admin.post("/projects",{code:"EXIST",name:"Existing"})).json();
  const p="/projects/"+project.id;
  const folder=async(parentId:string,name:string)=>(await admin.post(p+"/folders",{parentId,name})).json().id;
  const parent=await folder(project.rootFolderId,"Dự toán");
  const id=await folder(parent,"Báo giá");
  const orig=await admin.upload(p+"/folders/"+id+"/files","note.txt","keep");
  expect(orig.statusCode,orig.body).toBe(200);
  const res=await admin.upload(p+"/estimates/quotes","vendor.pdf","%PDF-1.5 body");
  expect(res.statusCode,res.body).toBe(409);
  expect((await admin.get(p+"/estimates/quotes")).json()).toEqual([]);
  expect((await admin.get(p+"/folders/"+id+"/contents")).json().files).toHaveLength(1);
});

it("stores Vietnamese supplier names and immutable versions in a Vietnamese ISO project",async()=>{
  const slotCompanies:Record<string,string>={};
  for (const [slot,code] of [["idare","ADM"],["musavir","TV"],["tasarimci","TK"],["yuklenici","NT"]] as const)
    slotCompanies[slot]=(await admin.post("/companies",{name:"Quote "+code,code})).json().id;
  const project=await admin.post("/projects/from-template",{code:"QN1",name:"Test ISO",templateId:"iso19650-vi",language:"vi",slotCompanies});
  expect(project.statusCode,project.body).toBe(200);
  const path="/projects/"+project.json().id+"/estimates/quotes";
  const name="Vật liệu tháng 8.xlsx";
  const data=excel("xlsx");
  const [one,two]=await Promise.all([admin.upload(path,name,data),admin.upload(path,name,data)]);
  expect(one.statusCode,one.body).toBe(200);
  expect(two.statusCode,two.body).toBe(200);
  expect(one.json()).toEqual(two.json());
  expect((await admin.get(path)).json()).toEqual([one.json()]);
});
