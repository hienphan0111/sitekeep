import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users, auditLog } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

describe("managed backup control", () => {
  let app: FastifyInstance, handle: DbHandle, dir: string, admin: string, member: string;
  const url = "/api/v1/admin/storage/backups";
  const paired = "/api/v1/backup-transfer";
  const token = randomBytes(32).toString("hex");
  const auth = {authorization:"Backup "+token};
  const digest = (s:string) => createHash("sha256").update(s).digest("hex");
  const snapshot = "20260422T112233Z";
  const record = { id: snapshot, dbBytes: 101, fileBytes: 2000, verified: true, restored: false };
  const state = () => ({ updatedAt: Math.floor(Date.now()/1000), totalBytes: 12000, freeBytes: 8000, snapshots: [record], job: null });
  const report = (s: unknown) => writeFile(join(dir, "status.json"), JSON.stringify(s));
  const get = (cookie = admin) => app.inject({ method: "GET", url, headers: { cookie } });
  const post = (payload: object, cookie = admin) => app.inject({ method: "POST", url, headers: { cookie }, payload });
  const restore = { action: "restore", snapshot, confirm: snapshot };
  const putDays = (days:unknown, previousDays:number|null, confirm:boolean, cookie=admin) =>
    app.inject({method:"PUT",url:"/api/v1/admin/storage/retention",headers:{cookie},payload:{days,previousDays,confirm}});
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "nni-backups-"));
    await mkdir(join(dir, "inbox"));
    handle = await openDb("memory://");
    const storage = new LocalStorage(join(dir, "storage"));
    app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), backupControl: dir,
      backupPullHash: digest(token) });
    const password = "Testing-1234567";
    const passwordHash = await hashPassword(password);
    const signIn = async (name: string, isAdmin: boolean) => {
      const email = name + "@nni.test";
      await handle.db.insert(users).values({ email, name, isAdmin, passwordHash });
      const r = await app.inject({ method:"POST", url:"/api/v1/auth/login",payload:{email,password} });
      return "cde_session=" + r.cookies.find(c => c.name === "cde_session")!.value;
    };
    admin = await signIn("owner",true);
    member = await signIn("member",false);
  });
  afterAll(async () => {
    await app.close();
    await handle.close();
    await rm(dir,{ recursive:true,force:true });
  });

  it("keeps backup metadata and commands private", async () => {
    expect((await get("")).statusCode).toBe(401);
    expect((await get(member)).statusCode).toBe(403);
    expect((await post(restore,member)).statusCode).toBe(403);
    const key = await app.inject({method:"POST",url:"/api/v1/auth/tokens",headers:{cookie:admin},payload:{name:"limited",scope:"read"}});
    expect(key.statusCode).toBe(200);
    for (const path of ["backups","projects"]) {
      const r = await app.inject({method:"GET",url:"/api/v1/admin/storage/"+path,headers:{authorization:"Bearer "+key.json().token}});
      expect(r.statusCode).toBe(403);
    }
  });
  it("restricts changes to signed-in admins, rejects stale updates and audits retention", async () => {
    const retention = { days:30, removed:0, lastRun:null, failed:false };
    const file = join(dir,"inbox","retention");
    await report(state());
    expect((await get()).json().retention).toBeNull();
    expect((await putDays(5,null,true)).statusCode).toBe(503);
    await report({...state(),retention});
    expect((await get()).json().retention).toEqual(retention);
    expect((await putDays(5,30,true,member)).statusCode).toBe(403);
    expect((await putDays(5,30,true,"")).statusCode).toBe(401);
    for (const bad of [0, -1, 1.5, 3651, "30", "off\n1"]) expect((await putDays(bad,30,true)).statusCode).toBe(400);
    expect((await putDays(5,30,false)).statusCode).toBe(400);
    expect((await putDays(5,15,true)).statusCode).toBe(409);
    expect((await putDays(60,30,false)).statusCode).toBe(200);
    expect(await readFile(file,"utf8")).toBe("60\n");
    expect((await get()).json().retention.days).toBe(60);
    expect((await putDays(null,60,false)).statusCode).toBe(200);
    expect(await readFile(file,"utf8")).toBe("off\n");
    expect((await putDays(90,null,false)).statusCode).toBe(400);
    const updates = await Promise.all([putDays(90,null,true),putDays(20,null,true)]);
    expect(updates.map(x=>x.statusCode).sort()).toEqual([200,409]);
    const logs = await handle.db.select().from(auditLog).where(eq(auditLog.action,"storage.retention_requested"));
    expect(logs).toHaveLength(3);
    await report({...state(),retention,updatedAt:1});
    expect((await putDays(5,30,true)).statusCode).toBe(503);
    await rm(file);
  });
  it("pairs a read-only receiver with the current encrypted artifact only", async () => {
    await report(state());
    const text = "age-encryption.org/v1\nTEST";
    const portable = {id:snapshot,bytes:text.length,sha256:digest(text)};
    await mkdir(join(dir,"exports"));
    await writeFile(join(dir,"exports",snapshot+".tar.age"),text);
    await writeFile(join(dir,"portable.json"),JSON.stringify(portable));
    const read = (path:string,headers:Record<string,string>) => app.inject({method:"GET",url:path,headers});
    const manual = "/api/v1/admin/storage/portable/"+snapshot;
    expect((await read(manual,{cookie:member})).statusCode).toBe(403);
    expect((await read(manual,{cookie:admin})).body).toBe(text);
    expect((await read(paired,{})).statusCode).toBe(401);
    expect((await read(paired,{authorization:"Backup "+randomBytes(32).toString("hex")})).statusCode).toBe(401);
    expect((await read(paired,auth)).json()).toEqual(portable);
    expect((await read(url,auth)).statusCode).toBe(401);
    expect((await read(paired+"/db.dump",auth)).statusCode).toBe(404);
    const encrypted = await read(paired+"/"+snapshot,auth);
    expect(encrypted.body).toBe(text);
    expect(encrypted.headers["cache-control"]).toBe("no-store");
    const ack = (sha256:string) => app.inject({method:"POST",url:paired,headers:auth,payload:{id:snapshot,sha256}});
    expect((await ack(digest("invalid"))).statusCode).toBe(409);
    expect((await get()).json().offsite).toBe(false);
    expect((await ack(portable.sha256)).statusCode).toBe(200);
    expect((await get()).json().offsite).toBe(true);
    expect((await get()).json().offsiteAt).toBeGreaterThan(0);
    await rm(join(dir,"portable.json"));
    expect((await read(paired,auth)).statusCode).toBe(404);
  });
  it("blocks missing, stale or malformed status and strips worker-only metadata", async () => {
    await rm(join(dir,"status.json"),{force:true});
    expect((await get()).json()).toMatchObject({enabled:true,stale:true,snapshots:[]});
    for (const s of [{...state(),updatedAt:1},{...state(),snapshots:[{...record,id:"../db"}]}]) {
      await report(s);
      expect((await get()).json().stale).toBe(true);
      expect((await post(restore)).statusCode).toBe(503);
    }
    await report({...state(),credentials:"secret",snapshots:[{...record,path:"secret"}]});
    const r = await get();
    expect(r.json()).toMatchObject({enabled:true,driver:"local",stale:false,offsite:false,snapshots:[record]});
    expect(r.body).not.toContain("secret");
  });
  it("requires an existing snapshot and explicit matching confirmation for isolated recovery", async () => {
    await report(state());
    for (const p of [{action:"restore",snapshot},{...restore,confirm:"bad"},{action:"delete",snapshot},
      {action:"verify",snapshot:"../db"},{action:"snapshot",snapshot},{...restore,path:"/data"}]) {
      expect((await post(p)).statusCode).toBe(400);
    }
    expect((await post({action:"verify",snapshot:"20260101T000000Z"})).statusCode).toBe(404);
    await report({...state(),snapshots:[{...record,restored:true}]});
    expect((await post(restore)).statusCode).toBe(409);
  });
  it("publishes exactly one atomic request, audits and follows worker state", async () => {
    await report(state());
    const results = await Promise.all([post(restore),post(restore)]);
    expect(results.map(r=>r.statusCode).sort()).toEqual([202,409]);
    const id = results.find(r=>r.statusCode===202)!.json().id;
    const request = join(dir,"inbox","request");
    expect(await readFile(request,"utf8")).toBe(id+" restore "+snapshot+"\n");
    expect((await get()).json().job).toMatchObject({id,state:"queued",snapshot});
    const job = {id,action:"restore",snapshot,state:"running"};
    await report({...state(),job});
    expect((await get()).json().job.state).toBe("running");
    await rm(request);
    expect((await post({action:"snapshot",snapshot:null})).statusCode).toBe(409);
    await report({...state(),job:{...job,state:"succeeded"}});
    expect((await get()).json().job.state).toBe("succeeded");
    const rows = await handle.db.select().from(auditLog).where(eq(auditLog.action,"storage.restore_requested"));
    expect(rows.some(r=>r.targetId===id)).toBe(true);
    for (const action of ["snapshot","verify"]) {
      const res = await post({action,snapshot:action==="snapshot"?null:snapshot});
      expect(res.statusCode).toBe(202);
      expect(await readFile(request,"utf8")).toBe(res.json().id+" "+action+" "+(action==="snapshot"?"-":snapshot)+"\n");
      await rm(request);
    }
  });
});
