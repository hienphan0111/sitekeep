/** Set-up shared by the project export tests of the modules (test/modules/<id>/project-export.test.ts). */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import JSZip from "jszip";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { ProjectExportManifest } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { folderGrants, folders, memberRoles, projectCdeSettings, projectRoles, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

export const PW = "Sifre-1234567";

export interface Install {
  handle: DbHandle;
  app: FastifyInstance;
  jobs: JobQueue;
  storage: LocalStorage;
  dir: string;
  close(): Promise<void>;
}

export async function install(people: { email: string; name: string; isAdmin?: boolean }[]): Promise<Install> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "7dcde-module-export-"));
  const handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  const app = await buildApp({ db: handle.db, storage, jobs, closeout: { minFreeBytes: 0, maxBytes: null, retentionDays: 7 } });
  const passwordHash = await hashPassword(PW);
  await handle.db.insert(users).values(people.map((p) => ({ ...p, passwordHash, isAdmin: !!p.isAdmin })));
  return {
    handle,
    app,
    jobs,
    storage,
    dir,
    async close() {
      await app.close();
      await handle.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function client(inst: Install, email: string) {
  const res = await inst.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  const cookie = `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  const call = async (method: string, url: string, payload?: unknown) => {
    const r = await inst.app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie, "accept-language": "en" }, payload: payload as object });
    let body: any = null;
    try {
      body = r.body ? r.json() : null;
    } catch {
      body = r.body;
    }
    return { status: r.statusCode, body, raw: r.rawPayload as Buffer };
  };
  const upload = async (url: string, fields: Record<string, string>, file: { name: string; data: Buffer | string }) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", new Blob([typeof file.data === "string" ? Buffer.from(file.data) : file.data]), file.name);
    const req = new Request("http://x", { method: "POST", body: form });
    const r = await inst.app.inject({
      method: "POST",
      url: `/api/v1${url}`,
      headers: { cookie, "accept-language": "en", "content-type": req.headers.get("content-type")! },
      payload: Buffer.from(await req.arrayBuffer()),
    });
    return { status: r.statusCode, body: r.json() };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    del: (u: string) => call("DELETE", u),
    upload,
  };
}
export type Client = Awaited<ReturnType<typeof client>>;

/**
 * A project with a system administrator, a project administrator (Pelin) and a member of a task team
 * (Murat) whose WIP folder Pelin cannot see under the team-only rule; one file in the team's WIP and
 * one in Published.
 */
export async function teamProject(inst: Install, code: string) {
  const admin = await client(inst, "admin@7d.test");
  const p = (await admin.post("/projects", { code, name: `${code} project`, template: "iso19650" })).body;
  const pid = p.id as string;
  for (const email of ["pelin@7d.test", "murat@7d.test"]) expect((await admin.post(`/projects/${pid}/members`, { email, isProjectAdmin: email === "pelin@7d.test" })).status).toBe(200);
  const fs = await inst.handle.db.select().from(folders).where(eq(folders.projectId, pid));
  const wip = fs.find((f) => f.state === "wip")!.id;
  const published = fs.find((f) => f.state === "published")!.id;
  const teamWip = (await admin.post(`/projects/${pid}/folders`, { parentId: wip, name: "ARC team" })).body.id as string;
  const up = async (folder: string, name: string, text: string) => {
    const r = await admin.upload(`/projects/${pid}/folders/${folder}/files`, {}, { name, data: text });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const file = (await admin.get(`/projects/${pid}/files/${r.body.results[0].fileId}`)).body;
    return { fileId: file.id as string, versionId: file.latest.id as string };
  };
  const secret = await up(teamWip, "TEAM-SECRET.txt", "only the team");
  const shared = await up(published, "DOC-P.txt", "published text");
  const [team] = await inst.handle.db.insert(projectRoles).values({ projectId: pid, name: "ARC", kind: "task_team", code: "ARC" }).returning();
  const [m] = await inst.handle.db.select().from(users).where(eq(users.email, "murat@7d.test"));
  await inst.handle.db.insert(memberRoles).values({ projectId: pid, userId: m!.id, roleId: team!.id });
  await inst.handle.db.update(folders).set({ ownerTeamId: team!.id }).where(eq(folders.id, teamWip));
  await inst.handle.db.update(projectCdeSettings).set({ wipPolicy: "team_only", adminSeesWip: false }).where(eq(projectCdeSettings.projectId, pid));
  // The team edits its WIP folder.
  await inst.handle.db.insert(folderGrants).values({ folderId: teamWip, subjectType: "role", subjectId: team!.id, level: "edit" });
  return {
    pid,
    rootFolderId: p.rootFolderId as string,
    folders: { wip, teamWip, published },
    secret,
    shared,
    admin,
    pelin: await client(inst, "pelin@7d.test"),
    murat: await client(inst, "murat@7d.test"),
    muratId: m!.id,
  };
}

export const PEOPLE = [
  { email: "admin@7d.test", name: "Admin", isAdmin: true },
  { email: "pelin@7d.test", name: "Pelin Project Admin" },
  { email: "murat@7d.test", name: "Murat Team Member" },
];

/** Exports as `who`, waits for the job and returns the ZIP, its manifest and a checksum check. */
export async function exportZip(inst: Install, who: Client, pid: string) {
  const r = await who.post(`/projects/${pid}/exports`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await inst.jobs.drain();
  const done = (await who.get(`/projects/${pid}/exports/${r.body.id}`)).body;
  expect(done.status, done.error).toBe("done");
  const res = await who.get(`/projects/${pid}/exports/${r.body.id}/download`);
  expect(res.status).toBe(200);
  const zip = await JSZip.loadAsync(res.raw);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
  const sums = new Map(
    (await zip.file("SHA256SUMS")!.async("string"))
      .trim()
      .split("\n")
      .map((l) => [l.slice(66), l.slice(0, 64)] as const),
  );
  // Every entry is in SHA256SUMS with the right hash.
  expect([...sums.keys()].sort()).toEqual(names.filter((n) => n !== "SHA256SUMS").sort());
  for (const [name, hash] of sums) expect(createHash("sha256").update(await zip.file(name)!.async("nodebuffer")).digest("hex"), name).toBe(hash);
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string")) as ProjectExportManifest;
  const text = (name: string) => {
    const f = zip.file(name);
    expect(f, name).toBeTruthy();
    return f!.async("string");
  };
  const json = async <T = any>(name: string) => JSON.parse(await text(name)) as T;
  return { done, zip, names, manifest, text, json, bytes: (name: string) => zip.file(name)!.async("nodebuffer") };
}
