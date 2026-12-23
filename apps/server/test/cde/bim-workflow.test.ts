import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BimRule } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { closeoutLimits } from "../../src/closeout/config.js";
import { runCloseoutJob } from "../../src/closeout/build.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { bimDocuments, closeoutArchives, files, folders, qualityPolicies, reviewFiles, reviewMarks, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";

const password = "Test-1234567";
const limits = closeoutLimits({ minFreeBytes: 0 });
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
let storage: LocalStorage;
let admin: string;
let reviewer: string;
let adminId: string;
let reviewerId: string;
const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, cookie = admin) =>
  app.inject({ method, url: "/api/v1" + url, headers: { cookie, "x-sitekeep-language": "vi" }, payload });
async function login(email: string) {
  const r = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
  expect(r.statusCode, r.body).toBe(200);
  return "cde_session=" + r.cookies.find((c) => c.name === "cde_session")!.value;
}

function refused(res: { statusCode: number; body: string; json(): unknown }) {
  expect(res.statusCode, res.body).toBe(400);
  expect(res.json()).toMatchObject({ error: "bim_policy", details: { bim: { kind: "BEP", version: 1, sectionId: "review" } } });
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "nni-bim-workflow-"));
  handle = await openDb("memory://");
  storage = new LocalStorage(dataDir);
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), closeout: limits });
  const passwordHash = await hashPassword(password);
  const people = await handle.db.insert(users).values([
    { email: "admin@bim.test", name: "Admin", passwordHash, isAdmin: true },
    { email: "reviewer@bim.test", name: "Reviewer", passwordHash },
  ]).returning();
  adminId = people[0]!.id;
  reviewerId = people[1]!.id;
  admin = await login(people[0]!.email);
  reviewer = await login(people[1]!.email);
});

afterAll(async () => {
  await app?.close();
  await handle?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function setup(code: string) {
  const p = await call("POST", "/projects", { code, name: code, template: "iso19650" });
  expect(p.statusCode, p.body).toBe(200);
  const projectId = p.json().id as string;
  const base = "/projects/" + projectId;
  const post = (url: string, payload: object, cookie?: string) => call("POST", base + url, payload, cookie);
  const patch = (url: string, payload: object) => call("PATCH", base + url, payload);
  const remove = (url: string) => call("DELETE", base + url);
  const rows = await handle.db.select().from(folders).where(eq(folders.projectId, projectId));
  const folder = (state: string) => rows.find((f) => f.state === state)!.id;
  expect((await post("/members", { email: "reviewer@bim.test" })).statusCode).toBe(200);
  const t = await post("/workflow-templates", { name: "BIM", steps: [{
    name: "Check", assignees: [{ type: "role", id: "project_admin" }, { type: "user", id: reviewerId }],
    rule: "any", days: 1, outcomes: ["approved", "approved_with_comments", "rejected"],
  }] });
  expect(t.statusCode, t.body).toBe(200);
  const review = (versionId: string, targetFolderId?: string) => ({
    templateId: t.json().id, versionIds: [versionId], name: "Review", targetFolderId,
  });
  const decide = (r: { id: string; files: { id: string }[] }, outcome: string, cookie?: string) =>
    post("/reviews/" + r.id + "/submit", { files: r.files.map((f) => ({ reviewFileId: f.id, outcome })) }, cookie);
  const upload = async (folderId: string, name: string, revision = "", content = "model") => {
    const form = new FormData();
    if (revision) form.append("revisionCode", revision);
    form.append("file", new Blob([content]), name);
    const req = new Request("http://test", { method: "POST", body: form });
    const r = await app.inject({ method: "POST", url: "/api/v1" + base + "/folders/" + folderId + "/files",
      headers: { cookie: admin, "content-type": req.headers.get("content-type")! }, payload: Buffer.from(await req.arrayBuffer()) });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().results[0] as { fileId: string; versionId: string };
  };
  const approve = async (...rules: [BimRule["stage"], BimRule["key"], string?][]) => {
    await handle.db.insert(bimDocuments).values({
      projectId, kind: "BEP", version: 1, status: "approved", title: "Project rules",
      sections: [{ id: "review", title: "Review", body: "Review requirements" }],
      rules: rules.map(([stage, key, value]) => ({ stage, key, value: value ?? "", sectionId: "review" })),
      authorId: reviewerId, authorName: "Reviewer", submittedAt: new Date(), submittedBy: reviewerId,
      decidedAt: new Date(), decidedBy: adminId, decisionName: "Admin",
    });
  };
  return { projectId, post, patch, remove, folder, review, decide, upload, approve };
}

it("checks the exact version during preview, launch, file additions and positive decisions", async () => {
  const p = await setup("BRV");
  const old = await p.upload(p.folder("wip"), "draft.txt");
  const running = await p.post("/reviews", p.review(old.versionId));
  expect(running.statusCode, running.body).toBe(200);
  const fixed = await p.upload(p.folder("wip"), "draft.txt", "P01.01");
  await p.approve(["review", "revision"]);
  const preview = await p.post("/reviews/preview", p.review(old.versionId));
  expect(preview.json()).toMatchObject({ ok: false, problems: [expect.any(String)] });
  refused(await p.post("/reviews", p.review(old.versionId)));
  refused(await p.decide(running.json(), "approved"));
  expect((await p.decide(running.json(), "rejected")).statusCode).toBe(200);
  const valid = await p.post("/reviews", p.review(fixed.versionId));
  expect(valid.statusCode, valid.body).toBe(200);
  const another = await p.upload(p.folder("wip"), "missing.txt");
  const added = await p.post("/reviews/" + valid.json().id + "/files", { versionIds: [another.versionId] });
  refused(added);
});

it("checks a newly approved IFC threshold before the final decision and still allows rejection", async () => {
  const p = await setup("BIF");
  const sample = readFileSync(new URL("../fixtures/coord-arch.ifc", import.meta.url), "utf8");
  const model = await p.upload(p.folder("wip"), "design.ifc", "", sample);
  const running = await p.post("/reviews", p.review(model.versionId));
  expect(running.statusCode, running.body).toBe(200);
  await handle.db.insert(qualityPolicies).values({ projectId: p.projectId, revision: 1, rules: {
    minimum: 0, requirements: ["IFCWALL:Pset_WallCommon.FireRating"], classification: true,
    grids: [], elevations: [], origin: null, angle: null, toleranceMm: 5,
  } });
  await p.approve(["review", "ifcScore", "100"]);
  const result = await p.decide(running.json(), "approved");
  expect(result.statusCode, result.body).toBe(400);
  expect(result.body).toContain("BEP v1");
  expect((await p.decide(running.json(), "rejected")).statusCode).toBe(200);
});

it("checks upload and state rules on renames and manual copies without requiring review for a simple rename", async () => {
  const p = await setup("BRN");
  const wip = p.folder("wip");
  const draft = await p.upload(wip, "draft.pdf");
  const shared = await p.upload(p.folder("shared"), "shared.pdf");
  await p.approve(["upload", "allowedExtensions", "pdf,ifc"], ["shared", "allowedExtensions", "pdf"], ["shared", "reviewOnly"]);
  refused(await p.patch("/files/" + draft.fileId, { name: "draft.txt" }));
  refused(await p.post("/files/" + draft.fileId + "/copy", { folderId: wip, name: "copy.txt" }));
  refused(await p.patch("/files/" + shared.fileId, { name: "shared.ifc" }));
  const ok = await p.patch("/files/" + shared.fileId, { name: "renamed.pdf" });
  expect(ok.statusCode, ok.body).toBe(200);
});

it("blocks direct moves, copies, admin overrides and inherited folder moves, allowing independent review", async () => {
  const p = await setup("BTR");
  const wip = p.folder("wip");
  const shared = p.folder("shared");
  const root = (await p.post("/folders", { parentId: wip, name: "Team" })).json().id;
  const child = (await p.post("/folders", { parentId: root, name: "Plans" })).json().id;
  const file = await p.upload(child, "plan.txt");
  await p.approve(["shared", "reviewOnly"], ["approval", "independentApproval"]);
  const route = "/files/" + file.fileId;
  for (const res of [
    await p.patch(route, { folderId: shared }),
    await p.post(route + "/transition", { toFolderId: shared, reason: "Override" }),
    await p.post(route + "/copy", { folderId: shared }),
    await p.patch("/folders/" + root, { parentId: shared }),
    await p.patch("/folders/" + root, { state: "shared" }),
  ]) refused(res);
  const result = await p.post("/reviews", p.review(file.versionId, shared));
  expect(result.statusCode, result.body).toBe(200);
  const self = await p.decide(result.json(), "approved_with_comments");
  refused(self);
  const saved = await handle.db.select().from(reviewMarks).where(eq(reviewMarks.reviewFileId, result.json().files[0].id));
  expect(saved).toHaveLength(0);
  const ok = await p.decide(result.json(), "approved", reviewer);
  expect(ok.statusCode, ok.body).toBe(200);
  const copies = await handle.db.select().from(files).where(and(eq(files.folderId, shared), eq(files.name, "plan.txt")));
  expect(copies).toHaveLength(1);
  const copy = copies[0]!;
  expect((await p.remove("/files/" + copy.id)).statusCode).toBeLessThan(300);
  expect((await p.post("/trash/files/" + copy.id + "/restore", {})).statusCode).toBe(200);
});

it("guards code removal, restore-as and restored subtrees under a different state", async () => {
  const p = await setup("BRS");
  const wip = p.folder("wip");
  const parent = (await p.post("/folders", { parentId: wip, name: "Parent" })).json().id;
  const child = (await p.post("/folders", { parentId: parent, name: "Sub" })).json().id;
  await p.upload(child, "sub.pdf", "P01.01");
  const file = await p.upload(wip, "plan.pdf", "P01.01");
  await p.approve(["upload", "allowedExtensions", "pdf"], ["upload", "revision"], ["shared", "reviewOnly"]);
  refused(await p.patch("/versions/" + file.versionId + "/codes", { revisionCode: null }));
  expect((await p.remove("/files/" + file.fileId)).statusCode).toBeLessThan(300);
  const restore = "/trash/files/" + file.fileId + "/restore";
  refused(await p.post(restore, { name: "plan.exe" }));
  expect((await p.post(restore, { name: "fixed.pdf" })).statusCode).toBe(200);
  expect((await p.remove("/folders/" + child)).statusCode).toBeLessThan(300);
  expect((await p.patch("/folders/" + parent, { parentId: p.folder("shared") })).statusCode).toBe(200);
  refused(await p.post("/trash/folders/" + child + "/restore", {}));
});

it("keeps a non-compliant approved version out of Published and records the failed copy", async () => {
  const p = await setup("BPU");
  const draft = await p.upload(p.folder("wip"), "draft.txt");
  const published = p.folder("published");
  const review = await p.post("/reviews", p.review(draft.versionId, published));
  expect(review.statusCode, review.body).toBe(200);
  await p.approve(["published", "revision"]);
  const result = await p.decide(review.json(), "approved");
  expect(result.statusCode, result.body).toBe(200);
  const [row] = await handle.db.select().from(reviewFiles).where(eq(reviewFiles.reviewId, review.json().id));
  expect(row).toMatchObject({ copiedFileId: null, copyError: expect.stringContaining("BEP v1") });
  expect(await handle.db.select().from(files).where(eq(files.folderId, published))).toHaveLength(0);
});

it("blocks closeout while a review is open, including queued jobs and a previously completed archive", async () => {
  const p = await setup("BCL");
  const published = await p.upload(p.folder("published"), "final.txt");
  await p.approve(["closeout", "noOpenReviews"]);
  const archive = () => p.post("/closeout/archives", {});
  const run = (archiveId: string) => runCloseoutJob({ db: handle.db, storage, limits }, { archiveId });
  const complete = await archive();
  expect(complete.statusCode, complete.body).toBe(200);
  await run(complete.json().id);
  const queued = await archive();
  expect(queued.statusCode, queued.body).toBe(200);
  const review = await p.post("/reviews", p.review(published.versionId));
  expect(review.statusCode, review.body).toBe(200);
  await expect(run(queued.json().id)).rejects.toThrow();
  const [job] = await handle.db.select().from(closeoutArchives).where(eq(closeoutArchives.id, queued.json().id));
  expect(job).toMatchObject({ status: "failed", storageKey: null });
  refused(await archive());
  refused(await p.post("/close", {}));
  expect((await p.decide(review.json(), "rejected")).statusCode).toBe(200);
  expect((await p.post("/close", {})).statusCode).toBe(200);
});
