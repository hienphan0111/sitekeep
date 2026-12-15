/**
 * Module parts of the full project export (SDK 0.34.0, docs/features/PROJECT_EXPORT.md → Module parts):
 * a module's entries under modules/<id>/ in the same streamed ZIP (SHA256SUMS and the manifest's checksum
 * list cover them), its schema and counts in manifest.modules, its estimate in the Export tab's preview,
 * the requester's scope handed to it (a project administrator's export leaves a task team's WIP out
 * under the team-only rule, as the core does), a module whose part fails flagged in the manifest and the
 * notification, an entry that fails while written failing the export, the works part, and the restore
 * report naming the parts it does not restore.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import JSZip from "jszip";
import { and, eq } from "drizzle-orm";
import type { ProjectExportManifest, ProjectImportDto } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { folders, memberRoles, notifications, projectCdeSettings, projectRoles, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { registerExportContributorForTests } from "../../src/portability/module-parts.js";
import type { ProjectExportContributor } from "../../src/sdk/module.js";
import { hasManage } from "../helpers/modules.js";

const PW = "Sifre-1234567";

interface Install {
  handle: DbHandle;
  app: FastifyInstance;
  jobs: JobQueue;
  storage: LocalStorage;
  dir: string;
}

async function install(people: { email: string; name: string; isAdmin?: boolean }[]): Promise<Install> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "7dcde-module-export-"));
  const handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  const app = await buildApp({ db: handle.db, storage, jobs, closeout: { minFreeBytes: 0, maxBytes: null, retentionDays: 7 } });
  const passwordHash = await hashPassword(PW);
  await handle.db.insert(users).values(people.map((p) => ({ ...p, passwordHash, isAdmin: !!p.isAdmin })));
  return { handle, app, jobs, storage, dir };
}

async function client(inst: Install, email: string) {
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
    return { status: r.statusCode, body, raw: r.rawPayload };
  };
  const multipart = async (url: string, parts: { name: string; value: string | Uint8Array; fileName?: string }[]) => {
    const form = new FormData();
    for (const p of parts) {
      if (p.fileName) form.append(p.name, new Blob([p.value as BlobPart]), p.fileName);
      else form.append(p.name, p.value as string);
    }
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
    del: (u: string) => call("DELETE", u),
    upload: (url: string, name: string, content: string) => multipart(url, [{ name: "file", value: content, fileName: name }]),
    multipart,
  };
}
type Client = Awaited<ReturnType<typeof client>>;

let A: Install;
let admin: Client;
let pa: Client;
let pid: string;
let F: { wip: string; teamWip: string; published: string };
let photoKey: string;
const PHOTO = Buffer.from("\x89PNG\r\n\x1a\n not really a photo, but bytes to copy");
const P = () => `/projects/${pid}`;
const off: (() => void)[] = [];

beforeAll(async () => {
  A = await install([
    { email: "admin@7d.test", name: "Admin", isAdmin: true },
    { email: "pa@7d.test", name: "Pelin Project Admin" },
    { email: "eda@7d.test", name: "Eda Editor" },
  ]);
});

afterEach(() => {
  while (off.length) off.pop()!();
});

afterAll(async () => {
  await A.app.close();
  await A.handle.close();
  rmSync(A.dir, { recursive: true, force: true });
});

async function exportAs(who: Client, status: "done" | "failed" = "done") {
  const r = await who.post(`${P()}/exports`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await A.jobs.drain().catch(() => undefined);
  const done = await who.get(`${P()}/exports/${r.body.id}`);
  expect(done.body.status, done.body.error).toBe(status);
  return done.body;
}

async function download(who: Client, id: string) {
  const res = await who.get(`${P()}/exports/${id}/download`);
  expect(res.status).toBe(200);
  return JSZip.loadAsync(res.raw);
}

const text = (zip: JSZip, name: string) => zip.file(name)!.async("string");
const json = async <T,>(zip: JSZip, name: string) => JSON.parse(await text(zip, name)) as T;

/** A module that writes the folders it may show (scope), a streamed CSV, a stored photo and a file reference. */
function demoModule(rows = 2500): ProjectExportContributor {
  return {
    schema: "sitekeep.demo-export/1",
    version: "9.9.9",
    async estimate(ctx) {
      const shown = [F.wip, F.teamWip, F.published].filter((id) => ctx.canSeeFolder(id));
      return { items: shown.length, bytes: PHOTO.length, counts: { folders: shown.length } };
    },
    async contribute(ctx, out) {
      const shown = [F.wip, F.teamWip, F.published].filter((id) => ctx.canSeeFolder(id));
      out.json("records.json", () => ({ scope: ctx.scope, folders: shown, lang: ctx.lang }));
      out.count("folders", shown.length);
      out.csv("rows.csv", ["n", "label", "obj"], function* () {
        for (let i = 0; i < rows; i++) yield [i, i % 7 === 0 ? "=SUM(A1)" : `row; ${i}`, i === 0 ? { a: 1 } : null];
      });
      out.count("rows", rows);
      out.storageFile("photos/photo.png", photoKey, { size: PHOTO.length });
      out.lines("refs.jsonl", async function* () {
        const [f] = await ctx.db.select().from(folders).where(eq(folders.id, F.published));
        yield `${JSON.stringify({ folder: f!.name })}\n`;
      });
      out.index("records.json");
    },
  };
}

describe("module parts of the project export", () => {
  it("sets up a project with a task team's WIP under the team-only rule", async () => {
    admin = await client(A, "admin@7d.test");
    pid = (await admin.post("/projects", { code: "MEX", name: "Module export", template: "iso19650" })).body.id;
    for (const email of ["pa@7d.test", "eda@7d.test"]) expect((await admin.post(`${P()}/members`, { email, isProjectAdmin: email === "pa@7d.test" })).status).toBe(200);
    pa = await client(A, "pa@7d.test");
    const fs = await A.handle.db.select().from(folders).where(eq(folders.projectId, pid));
    const of = (s: string) => fs.find((f) => f.state === s)!.id;
    F = { wip: of("wip"), teamWip: "", published: of("published") };
    F.teamWip = (await admin.post(`${P()}/folders`, { parentId: F.wip, name: "ARC team" })).body.id;
    expect((await admin.upload(`${P()}/folders/${F.published}/files`, "DOC-P.txt", "published text")).status).toBe(200);
    expect((await admin.upload(`${P()}/folders/${F.teamWip}/files`, "TEAM-SECRET.txt", "only the team")).status).toBe(200);
    const [team] = await A.handle.db.insert(projectRoles).values({ projectId: pid, name: "ARC", kind: "task_team", code: "ARC" }).returning();
    const [e] = await A.handle.db.select().from(users).where(eq(users.email, "eda@7d.test"));
    await A.handle.db.insert(memberRoles).values({ projectId: pid, userId: e!.id, roleId: team!.id });
    await A.handle.db.update(folders).set({ ownerTeamId: team!.id }).where(eq(folders.id, F.teamWip));
    await A.handle.db.update(projectCdeSettings).set({ wipPolicy: "team_only", adminSeesWip: false }).where(eq(projectCdeSettings.projectId, pid));
    photoKey = (await A.storage.put(Readable.from([PHOTO]), "test-module")).key;
    // An action (works.json: every work but transmittals). Actions are the Meetings module's (Manage):
    // without it (Community) the project has no works and works.json is empty.
    if (hasManage) {
      const w = await admin.post(`${P()}/works`, { typeKey: "aksiyon", title: "Scaffold inspection" });
      expect(w.status, JSON.stringify(w.body)).toBe(200);
    }
  });

  it("shows the module in the preview and counts its stored files in the size", async () => {
    off.push(registerExportContributorForTests("demo", demoModule()));
    // Installed modules (field, planning …) are listed too; this test looks at its own.
    const base = (await pa.get(`${P()}/exports`)).body;
    expect(base.estimate.modules.filter((m: { id: string }) => m.id === "demo")).toEqual([{ id: "demo", items: 2, bytes: PHOTO.length, counts: { folders: 2 } }]);
    off.pop()!();
    const without = (await pa.get(`${P()}/exports`)).body;
    expect(without.estimate.modules.some((m: { id: string }) => m.id === "demo")).toBe(false);
    expect(base.estimate.bytes - without.estimate.bytes).toBe(PHOTO.length);
  });

  let paZip: Buffer;
  it("writes the module's entries under modules/<id>/, in SHA256SUMS and the manifest, with the requester's scope", async () => {
    off.push(registerExportContributorForTests("demo", demoModule()));
    const done = await exportAs(pa);
    expect(done.counts).toMatchObject({ moduleFailures: 0, works: hasManage ? 1 : 0 });
    expect(done.counts.modules).toBeGreaterThanOrEqual(1);
    const res = await pa.get(`${P()}/exports/${done.id}/download`);
    paZip = res.raw as Buffer;
    const zip = await JSZip.loadAsync(paZip);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
    expect(names.filter((n) => n.startsWith("modules/demo/")).sort()).toEqual([
      "modules/demo/photos/photo.png",
      "modules/demo/records.json",
      "modules/demo/refs.jsonl",
      "modules/demo/rows.csv",
    ]);
    const { works } = await json<{ works: { category: string; title: string; events: unknown[]; revisions: unknown[] }[] }>(zip, "works.json");
    expect(works).toEqual(hasManage ? [expect.objectContaining({ category: "action", title: "Scaffold inspection", revisions: [] })] : []);

    // Scope: the team's WIP folder is hidden from Pelin, so the module leaves it out too.
    const records = await json<{ scope: string; folders: string[] }>(zip, "modules/demo/records.json");
    expect(records).toMatchObject({ scope: "visible" });
    expect(records.folders.sort()).toEqual([F.wip, F.published].sort());

    // Streamed CSV: BOM, header, every row, quoting and the formula guard.
    const csv = await text(zip, "modules/demo/rows.csv");
    const lines = csv.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2501);
    expect(lines[0]).toBe("﻿n;label;obj");
    expect(lines[1]).toBe(`0;'=SUM(A1);"{""a"":1}"`);
    expect(lines[2]).toBe(`1;"row; 1";`);
    expect(await zip.file("modules/demo/photos/photo.png")!.async("nodebuffer")).toEqual(PHOTO);
    expect(await text(zip, "modules/demo/refs.jsonl")).toContain("PUBLISHED");

    // Every module entry is in SHA256SUMS and the manifest's checksum list, with the right hash.
    const sums = new Map(
      (await text(zip, "SHA256SUMS"))
        .trim()
        .split("\n")
        .map((l) => [l.slice(66), l.slice(0, 64)] as const),
    );
    expect([...sums.keys()].sort()).toEqual(names.filter((n) => n !== "SHA256SUMS").sort());
    for (const [name, hash] of sums) expect(createHash("sha256").update(await zip.file(name)!.async("nodebuffer")).digest("hex"), name).toBe(hash);
    const manifest = await json<ProjectExportManifest>(zip, "manifest.json");
    for (const n of names.filter((x) => x.startsWith("modules/"))) expect(manifest.checksums.find((c) => c.path === n)?.sha256).toBe(sums.get(n));
    expect(manifest.contents.works).toBe("works.json");
    expect(manifest.modules!.filter((m) => m.id === "demo")).toEqual([
      {
        id: "demo",
        schema: "sitekeep.demo-export/1",
        version: "9.9.9",
        folder: "modules/demo/",
        status: "ok",
        error: null,
        entries: 4,
        bytes: manifest.checksums.filter((c) => c.path.startsWith("modules/demo/")).reduce((n, c) => n + c.size, 0),
        counts: { folders: 2, rows: 2500 },
        index: "modules/demo/records.json",
      },
    ]);
    expect(await text(zip, "README.txt")).toContain("modules/demo/");
  });

  it("gives a system administrator's export everything", async () => {
    off.push(registerExportContributorForTests("demo", demoModule(3)));
    const done = await exportAs(admin);
    const zip = await download(admin, done.id);
    const records = await json<{ scope: string; folders: string[] }>(zip, "modules/demo/records.json");
    expect(records.scope).toBe("full");
    expect(records.folders.sort()).toEqual([F.wip, F.teamWip, F.published].sort());
  });

  it("flags a module whose part fails, keeps nothing else of it and tells the requester", async () => {
    off.push(registerExportContributorForTests("demo", demoModule(3)));
    off.push(
      registerExportContributorForTests("broken", {
        schema: "sitekeep.broken-export/1",
        async contribute(_ctx, out) {
          out.json("half.json", () => ({ partial: true }));
          throw new Error("database of the module is unreachable");
        },
      }),
    );
    const done = await exportAs(pa);
    expect(done.counts).toMatchObject({ moduleFailures: 1 });
    const zip = await download(pa, done.id);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
    expect(names.filter((n) => n.startsWith("modules/broken/"))).toEqual(["modules/broken/EXPORT-FAILED.txt"]);
    expect(await text(zip, "modules/broken/EXPORT-FAILED.txt")).toContain("database of the module is unreachable");
    const manifest = await json<ProjectExportManifest>(zip, "manifest.json");
    expect(manifest.modules!.find((m) => m.id === "broken")).toMatchObject({ status: "failed", error: "database of the module is unreachable", counts: {}, index: null, entries: 1 });
    expect(manifest.modules!.find((m) => m.id === "demo")).toMatchObject({ status: "ok" });
    expect(await text(zip, "README.txt")).toContain("NOT EXPORTED");
    const [p] = await A.handle.db.select().from(users).where(eq(users.email, "pa@7d.test"));
    const n = await A.handle.db.select().from(notifications).where(and(eq(notifications.userId, p!.id), eq(notifications.kind, "project_export")));
    expect(n.some((x) => JSON.stringify(x.message).includes("exportReadyModuleFailures"))).toBe(true);
  });

  it("fails the whole export, naming the module, when an entry fails while it is written", async () => {
    off.push(
      registerExportContributorForTests("explode", {
        schema: "sitekeep.explode-export/1",
        async contribute(_ctx, out) {
          out.json("ok.json", () => ({ fine: true }));
          out.json("bad.json", () => {
            throw new Error("row 17 is not readable");
          });
        },
      }),
    );
    const failed = await exportAs(pa, "failed");
    expect(failed.error).toContain("module explode: row 17 is not readable");
  });

  it("refuses an unsafe or duplicate path of a module (flagged as a failed part)", async () => {
    off.push(
      registerExportContributorForTests("sneaky", {
        schema: "sitekeep.sneaky-export/1",
        async contribute(_ctx, out) {
          out.text("../../files/evil.txt", () => "x");
        },
      }),
    );
    const done = await exportAs(pa);
    const zip = await download(pa, done.id);
    expect(Object.keys(zip.files).some((n) => n.includes("evil"))).toBe(false);
    const manifest = await json<ProjectExportManifest>(zip, "manifest.json");
    const sneaky = manifest.modules!.find((m) => m.id === "sneaky")!;
    expect(sneaky).toMatchObject({ status: "failed" });
    expect(sneaky.error).toContain("invalid export path");
  });

  it("restores a package with module parts and reports them as not restored", async () => {
    const B = await install([{ email: "root@other.test", name: "Other Admin", isAdmin: true }]);
    try {
      const root = await client(B, "root@other.test");
      const r = await root.multipart("/project-imports", [
        { name: "code", value: "MEX2" },
        { name: "file", value: paZip, fileName: "MEX-export.zip" },
      ]);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      await B.jobs.drain();
      const done = (await root.get(`/project-imports/${r.body.id}`)).body as ProjectImportDto;
      expect(done.status, done.error ?? "").toBe("done");
      expect(done.report!.warnings.join("\n")).toContain("modules/demo/");
      if (hasManage) expect(done.report!.warnings.join("\n")).toContain("works.json");
    } finally {
      await B.app.close();
      await B.handle.close();
      rmSync(B.dir, { recursive: true, force: true });
    }
  });
});
