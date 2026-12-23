import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq, like } from "drizzle-orm";
import type { BimDocumentDto, BimDraftInput } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, folderGrants, memberRoles, projectMembers, projectRoles, projects, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { putSetting } from "../../src/ai/settings.js";
import { projectAiSettings } from "../../src/db/schema.js";
import JSZip from "jszip";

type Actor = { id: string; cookie: string };
let app: FastifyInstance, handle: DbHandle, dir: string;
let admin: Actor, editor: Actor, other: Actor, reviewer: Actor, viewer: Actor, outsider: Actor;
const api = (user: Actor, project: string, body?: object, suffix = "") => app.inject({
  method: body ? "POST" : "GET", url: "/api/v1/projects/" + project + "/bep" + suffix,
  headers: { cookie: user.cookie, "x-sitekeep-language": "vi" }, payload: body,
});
const draft = (kind: BimDraftInput["kind"] = "BEP"): BimDraftInput => ({
  id: null, revision: 0, kind, title: "Kế hoạch thực hiện BIM",
  sections: [{id: "a1", title: "Hồ sơ", body: "Bắt buộc có mã hồ sơ."}],
  rules: [{sectionId: "a1", stage: "upload", key: "documentCode", value: ""}],
});
const action = (who: Actor, doc: BimDocumentDto, name: string, comment = "") =>
  api(who, doc.projectId, {revision: doc.revision, comment}, "/" + doc.id + "/" + name);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "nni-bim-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(join(dir, "storage"));
  app = await buildApp({db: handle.db, storage, jobs: new JobQueue(handle.db, storage)});
  const password = "Nni-Bim.123456", passwordHash = await hashPassword(password);
  async function person(name: string, isAdmin = false) {
    const email = name + "@bim.test";
    const [row] = await handle.db.insert(users).values({email, name, passwordHash, isAdmin}).returning();
    const result = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: {email, password} });
    expect(result.statusCode).toBe(200);
    return {id:row!.id, cookie: "cde_session=" + result.cookies.find(c => c.name === "cde_session")!.value};
  }
  admin = await person("admin", true);
  editor = await person("editor");
  other = await person("other");
  reviewer = await person("reviewer");
  viewer = await person("viewer");
  outsider = await person("outsider");
});
afterAll(async () => {
  await app?.close();
  await handle?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function project(code: string): Promise<string> {
  const result = await app.inject({method:"POST",url:"/api/v1/projects",headers:{cookie:admin.cookie},payload:{code,name:code}});
  expect(result.statusCode, result.body).toBe(200);
  const {id, rootFolderId} = result.json();
  await handle.db.insert(projectMembers).values([editor, other, reviewer, viewer].map(u => ({
    projectId:id, userId:u.id, isProjectAdmin:u.id === reviewer.id,
  })));
  await handle.db.insert(folderGrants).values([editor, other, viewer].map(u => ({
    folderId:rootFolderId, subjectType:"user" as const, subjectId:u.id,
    level:u.id === viewer.id ? "view" as const : "edit" as const,
  })));
  return id;
}

it("extracts a Word preview only for editors, without writing or approving a draft", async () => {
  const pid = await project("IMPORT");
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Điểm chất lượng IFC tối thiểu 90%.</w:t></w:r></w:p></w:body></w:document>');
  const bytes = await zip.generateAsync({type:"nodebuffer"});
  const send = (who: Actor, name: string) => app.inject({ method: "POST", url: "/api/v1/projects/"+pid+"/bep/import",
    headers: {cookie:who.cookie,"content-type":"multipart/form-data; boundary=bimX"},
    payload: Buffer.concat([Buffer.from('--bimX\r\nContent-Disposition: form-data; name="file"; filename="'+name+'"\r\nContent-Type: application/octet-stream\r\n\r\n'),bytes,Buffer.from('\r\n--bimX--\r\n')]) });
  expect((await send(viewer,"a.docx")).statusCode).toBe(403);
  expect((await send(outsider,"a.docx")).statusCode).toBe(404);
  expect((await send(editor,"a.pdf")).statusCode).toBe(400);
  const preview = await send(editor,"a.docx");
  expect(preview.statusCode,preview.body).toBe(200);
  expect(preview.json().sections[0].body).toContain("tối thiểu 90%");
  expect(preview.headers["cache-control"]).toContain("no-store");
  expect((await api(editor,pid)).json().documents).toHaveLength(0);
});

it("reports live checks to project admins only, separately from editing rights", async () => {
  const pid = await project("INSPECT");
  expect((await api(editor,pid)).json().canInspect).toBe(false);
  expect((await api(reviewer,pid)).json().canInspect).toBe(true);
  expect((await api(editor,pid,undefined,"/compliance")).statusCode).toBe(403);
  const before = await api(reviewer,pid,undefined,"/compliance");
  expect(before.headers["cache-control"]).toContain("no-store");
  expect(before.json()).toMatchObject({projectId:pid,rows:[]});
  const doc = (await api(editor,pid,draft())).json<BimDocumentDto>();
  const submitted = (await action(editor,doc,"submit")).json<BimDocumentDto>();
  expect((await action(reviewer,submitted,"approve")).statusCode).toBe(200);
  expect((await api(reviewer,pid,undefined,"/compliance")).json().rows).toMatchObject([{key:"documentCode",status:"empty",sectionNumber:1}]);
});

it("requires separate project consent and never changes the installation policy", async () => {
  const pid = await project("AICONSENT");
  const toggle = (who: Actor,allowExternal:boolean) => app.inject({method:"PUT",
    url:"/api/v1/projects/"+pid+"/bep/ai-settings",headers:{cookie:who.cookie},payload:{allowExternal}});
  expect((await toggle(editor,true)).statusCode).toBe(403);
  expect((await toggle(reviewer,true)).statusCode).toBe(403);
  await putSetting(handle.db,"ai.mode","allow_external",admin.id);
  try {
    expect((await toggle(reviewer,true)).statusCode).toBe(200);
    expect((await api(editor,pid)).json().ai).toMatchObject({enabled:true,allowExternal:true,systemAllows:true});
    await putSetting(handle.db,"ai.mode","local_only",admin.id);
    expect((await api(editor,pid)).json().ai.systemAllows).toBe(false);
    expect((await toggle(reviewer,false)).statusCode).toBe(200);
    expect((await api(editor,pid)).json().ai.allowExternal).toBe(false);
  } finally { await putSetting(handle.db,"ai.mode",null,admin.id); }
});

it("binds the desktop AI export to the redacted preview, current session, project and privacy settings", async () => {
  const pid = await project("SUGGEST");
  const request = {provider:"codex",sections:[{id:"p1",title:"IFC",body:"Điểm chất lượng IFC tối thiểu 90%. hello@private.example"}]};
  const suggest = (body: object, who = editor) => api(who,pid,body,"/suggest");
  expect((await suggest(request)).statusCode).toBe(403);
  await putSetting(handle.db,"ai.mode","allow_external",admin.id);
  try {
    expect((await suggest(request)).statusCode).toBe(403);
    await handle.db.insert(projectAiSettings).values({projectId:pid,enabled:true,allowExternal:true});
    expect((await suggest(request,viewer)).statusCode).toBe(403);
    expect((await suggest({...request,sections:[...request.sections,...request.sections]})).statusCode).toBe(400);
    const res = await suggest(request);
    expect(res.statusCode,res.body).toBe(200);
    expect(res.json()).toMatchObject({state:"preview",external:true,desktop:true});
    expect(res.body).not.toContain("hello@");
    const confirmed = {...request,confirmation:res.json().confirmation};
    expect((await suggest(confirmed,reviewer)).json().state).toBe("preview");
    expect((await suggest({...confirmed,provider:"claude"})).json().state).toBe("preview");
    expect((await suggest({...confirmed,sections:draft().sections})).json().state).toBe("preview");
    const ready = await suggest(confirmed);
    expect(ready.json()).toMatchObject({state:"job",job:{provider:"codex",sections:res.json().sections}});
    expect(ready.body).not.toContain("hello@");
    await putSetting(handle.db,"ai.mode","off",admin.id);
    expect((await suggest(confirmed)).statusCode).toBe(403);
    expect((await api(admin,pid)).json().documents).toHaveLength(0);
  } finally { await putSetting(handle.db,"ai.mode",null,admin.id); }
});

it("checks project, folder and menu access for every write and action flag", async () => {
  const pid = await project("ACCESS"), second = await project("ISOLATED");
  expect((await api(outsider,pid)).statusCode).toBe(404);
  expect((await api(viewer,pid)).json().canCreate).toBe(false);
  expect((await api(viewer,pid,draft())).statusCode).toBe(403);
  const created = await api(editor,pid,draft());
  expect(created.statusCode,created.body).toBe(200);
  const doc = created.json<BimDocumentDto>();
  expect(doc).toMatchObject({version:1,revision:1,authorId:editor.id,status:"draft",canEdit:true});
  const update = {...draft(),id:doc.id,revision:1};
  expect((await api(other,pid,update)).statusCode).toBe(403);
  expect((await action(other,doc,"submit")).statusCode).toBe(403);
  expect((await api(admin,second,update)).statusCode).toBe(404);
  expect((await action(admin,{...doc,projectId:second},"submit")).statusCode).toBe(404);
  const [team] = await handle.db.insert(projectRoles).values({projectId:pid,name:"Read only"}).returning();
  await handle.db.insert(memberRoles).values({projectId:pid,userId:editor.id,roleId:team!.id});
  await handle.db.update(projects).set({settings:{menu:{access:{bep:{[team!.id]:"view"}}}}}).where(eq(projects.id,pid));
  expect((await api(editor,pid)).json()).toMatchObject({canCreate:false,documents:[{canEdit:false}]});
  expect((await api(editor,pid,update)).statusCode).toBe(403);
  expect((await api(other,pid)).json().canCreate).toBe(true);
  await handle.db.update(projects).set({settings:{menu:{hidden:["bep"]}}}).where(eq(projects.id,pid));
  expect((await api(editor,pid)).statusCode).toBe(403);
  expect((await api(reviewer,pid)).json().canCreate).toBe(true);
  await handle.db.update(projects).set({archived:true}).where(eq(projects.id,pid));
  expect((await api(admin,pid)).json()).toMatchObject({canCreate:false,documents:[{canEdit:false}]});
  expect((await api(admin,pid,update)).statusCode).toBe(403);
});

it("validates clauses, references, payload shape and review completeness", async () => {
  const pid = await project("RULES"), input = draft(), section = input.sections[0]!;
  for (const invalid of [
    {authorId:editor.id},{status:"approved"},{sections:[]},{sections:[section,section]},
    {revision:1},{title:" "},{sections:[{...section,id:"invalid id"}]},
    {rules:[{...input.rules[0],sectionId:"missing"}]},
    {rules:[{...input.rules[0],stage:"unknown"}]},
    {sections:[{...section,body:"x".repeat(20001)}]},
  ]) expect((await api(editor,pid,{...input,...invalid})).statusCode).toBe(400);
  const blank = (await api(editor,pid,{...input,sections:[{...section,body:"  "}]})).json<BimDocumentDto>();
  expect((await action(editor,blank,"submit")).statusCode).toBe(400);
  expect((await action(editor,blank,"submit","x".repeat(1001))).statusCode).toBe(400);
});

it("rejects conflicting approved formats across kinds without displacing a previous approval", async () => {
  const pid = await project("FORMATS");
  const propose = async(kind:BimDraftInput["kind"], value:string) => {
    const input = draft(kind);
    input.rules = [{sectionId:"a1", stage:"upload", key:"allowedExtensions", value}];
    const doc = (await api(editor,pid,input)).json<BimDocumentDto>();
    return (await action(editor,doc,"submit")).json<BimDocumentDto>();
  };
  const a = await propose("STANDARD","pdf"), b = await propose("PROTOCOL","ifc");
  const decisions = await Promise.all([action(admin,a,"approve"),action(admin,b,"approve")]);
  expect(decisions.map(r => r.statusCode).sort()).toEqual([200,409]);
  const documents = (await api(admin,pid)).json().documents as BimDocumentDto[];
  const approved = documents.find(d => d.status === "approved")!;
  const replacement = await propose(approved.kind,"rvt");
  // The old version of the same kind is replaced, so it does not restrict the new one.
  expect((await action(admin,replacement,"approve")).statusCode).toBe(200);
  const denied = await action(admin,documents.find(d => d.status === "review")!,"approve");
  expect(denied.statusCode).toBe(409);
  expect(denied.json().message).toContain("định dạng");
});

it("serializes concurrent drafts, optimistic saves and review decisions, including admin edits", async () => {
  const pid = await project("LOCKS");
  const created = await Promise.all([api(editor,pid,draft()),api(other,pid,draft())]);
  expect(created.map(r=>r.statusCode).sort()).toEqual([200,409]);
  const doc = created.find(r=>r.statusCode===200)!.json<BimDocumentDto>();
  const author = doc.authorId === editor.id ? editor : other;
  const save = {...draft(),id:doc.id,revision:doc.revision};
  expect((await api(author,pid,{...save,kind:"PROTOCOL"})).statusCode).toBe(400);
  const writes = await Promise.all([api(admin,pid,save),api(admin,pid,{...save,title:"New"})]);
  expect(writes.map(r=>r.statusCode).sort()).toEqual([200,409]);
  expect((await action(author,doc,"submit")).statusCode).toBe(409);
  const updated = writes.find(r=>r.statusCode===200)!.json<BimDocumentDto>();
  expect(updated.authorId).toBe(author.id);
  const review = (await action(author,updated,"submit")).json<BimDocumentDto>();
  expect(review).toMatchObject({status:"review",canEdit:false,submittedBy:author.id});
  expect((await action(admin,review,"approve")).statusCode).toBe(403);
  expect((await action(other,review,"approve")).statusCode).toBe(403);
  expect((await api(admin,pid,{...save,revision:review.revision})).statusCode).toBe(409);
  const decisions = await Promise.all([action(reviewer,review,"approve"),action(reviewer,review,"reject","Revise")]);
  expect(decisions.map(r=>r.statusCode).sort()).toEqual([200,409]);
});

it("keeps approved versions active through review and rejection, superseding only on independent approval", async () => {
  const {loadApprovedBimDocuments,loadApprovedBimRules} = await import("../../src/cde/bim-documents.js");
  const pid = await project("HISTORY");
  const active = async () => (await loadApprovedBimDocuments(handle.db,pid)).map(d=>d.id).sort();
  const submit = async (kind:BimDraftInput["kind"], author:Actor, submitter:Actor) => {
    const input = draft(kind);
    input.sections.push({id:"appendix",title:"Phụ lục",body:"Ghi chú."});
    const doc = (await api(author,pid,input)).json<BimDocumentDto>();
    const result = await action(submitter,doc,"submit");
    expect(result.statusCode,result.body).toBe(200);
    return result.json<BimDocumentDto>();
  };
  const first = await submit("BEP",admin,admin);
  expect(first).toMatchObject({canApprove:false,canReject:true});
  expect((await action(admin,first,"approve")).statusCode).toBe(403);
  expect((await action(reviewer,first,"approve","Đạt")).json()).toMatchObject({status:"approved",decidedBy:reviewer.id});
  const eir = await submit("EIR",editor,admin);
  expect((await action(admin,eir,"approve")).statusCode).toBe(403);
  expect((await action(reviewer,eir,"approve")).statusCode).toBe(200);
  const previous = [first.id,eir.id].sort();
  expect(await active()).toEqual(previous);
  const second = await submit("BEP",admin,admin);
  expect(second.version).toBe(2);
  expect(await active()).toEqual(previous);
  expect((await action(admin,second,"reject"," ")).statusCode).toBe(400);
  const returned = (await action(admin,second,"reject","Cần sửa")).json<BimDocumentDto>();
  expect(returned.status).toBe("rejected");
  expect((await action(admin,returned,"submit")).statusCode).toBe(409);
  expect(await active()).toEqual(previous);
  const third = await submit("BEP",editor,editor);
  expect(third.version).toBe(3);
  expect((await action(reviewer,third,"approve")).statusCode).toBe(200);
  expect(await active()).toEqual([third.id,eir.id].sort());
  expect(await loadApprovedBimRules(handle.db,pid)).toEqual([third,eir].map(({kind,version,projectId,rules}) =>
    ({kind,version,projectId,rules,sections:[{id:"a1"},{id:"appendix"}]})));
  const history = (await api(viewer,pid)).json().documents as BimDocumentDto[];
  expect(history.find(d=>d.id===first.id)).toMatchObject({status:"superseded",comment:"Đạt"});
  expect(history.find(d=>d.id===returned.id)).toMatchObject({status:"rejected",comment:"Cần sửa"});
  expect(await loadApprovedBimDocuments(handle.db,await project("NOLEAK"))).toEqual([]);
  const logs = await handle.db.select().from(auditLog).where(and(eq(auditLog.projectId,pid),like(auditLog.action,"bim.%")));
  expect(logs.map(a=>a.action)).toContain("bim.superseded");
});
