/**
 * Documents list columns (#357): the member's column choice per user and per project, the project
 * default only project administrators set, the optional listing data behind `?include=` and the
 * Excel export in the shown column order.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { cleanDocColumns, parseDocsListIncludes } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { fileVersions, files, users } from "../../src/db/schema.js";
import { docExtractions } from "../../src/db/schema-docintel.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { readXlsx } from "../../src/core/formats/xlsx.js";
import { extractionsByVersion } from "../../src/modules/documents/columns.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "sk-doccols-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@cols.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function api(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    return { status: res.statusCode, body: res.headers["content-type"]?.toString().includes("json") ? res.json() : null, raw: res.rawPayload, headers: res.headers };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    del: (u: string) => call("DELETE", u),
    upload: async (url: string, name: string) => {
      const form = new FormData();
      form.append("file", new Blob([name]), name);
      const req = new Request("http://x", { method: "POST", body: form });
      const res = await app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { cookie, "content-type": req.headers.get("content-type")! },
        payload: Buffer.from(await req.arrayBuffer()),
      });
      return res.json();
    },
  };
}

const STANDARD = {
  name: "Kodlama",
  delimiter: "-",
  fields: [
    { name: "Proje", type: "list", values: [{ code: "S02", description: "Yeşilvadi" }] },
    { name: "Disiplin", type: "list", values: [{ code: "ARC", description: "Mimari" }, { code: "STR", description: "Statik" }] },
    { name: "Sıra", type: "number", digits: 3 },
  ],
};

describe("cleanDocColumns / parseDocsListIncludes", () => {
  it("keeps strings once, in order, without the fixed columns", () => {
    expect(cleanDocColumns(["version", " nf:Disiplin ", "name", "check", "version", 3, "", "a\u0001b", "antet:title"])).toEqual([
      "version",
      "nf:Disiplin",
      "antet:title",
    ]);
    expect(cleanDocColumns("x")).toEqual([]);
    expect(cleanDocColumns(Array.from({ length: 500 }, (_, i) => `k${i}`))).toHaveLength(200);
  });
  it("knows only the listed includes", () => {
    expect([...parseDocsListIncludes("antet, nameFields,reviews,creator")].sort()).toEqual(["antet", "creator", "nameFields"]);
    expect(parseDocsListIncludes(undefined).size).toBe(0);
    expect([...parseDocsListIncludes(["antet", "x"])]).toEqual(["antet"]);
  });
});

describe("Documents list columns", () => {
  let admin: ReturnType<typeof api>, ayse: ReturnType<typeof api>, mehmet: ReturnType<typeof api>;
  let pid = "", pid2 = "", folderId = "";
  const P = () => `/projects/${pid}`;

  it("sets up two projects, a coded folder and members", async () => {
    admin = api(await login("admin@cols.test"));
    await admin.post("/users", { email: "ayse@cols.test", name: "Ayşe", password: PW });
    await admin.post("/users", { email: "mehmet@cols.test", name: "Mehmet", password: PW });
    const p = await admin.post("/projects", { code: "COL", name: "Sütunlar" });
    pid = p.body.id;
    pid2 = (await admin.post("/projects", { code: "COL2", name: "İkinci" })).body.id;
    for (const project of [pid, pid2]) {
      expect((await admin.post(`/projects/${project}/members`, { email: "ayse@cols.test", isProjectAdmin: true })).status).toBe(200);
      expect((await admin.post(`/projects/${project}/members`, { email: "mehmet@cols.test" })).status).toBe(200);
    }
    const standardId = (await admin.post(`${P()}/naming-standards`, STANDARD)).body.id;
    folderId = (await admin.post(`${P()}/folders`, { parentId: p.body.rootFolderId, name: "Paftalar" })).body.id;
    expect((await admin.patch(`${P()}/folders/${folderId}`, { namingStandardId: standardId })).status).toBe(200);
    for (const n of ["S02-ARC-001.pdf", "S02-STR-002.pdf"]) expect((await admin.upload(`${P()}/folders/${folderId}/files`, n)).results[0].fileId).toBeTruthy();
    ayse = api(await login("ayse@cols.test"));
    mehmet = api(await login("mehmet@cols.test"));
  });

  it("starts with nothing saved and lists the naming standard fields", async () => {
    const r = await mehmet.get(`${P()}/documents-columns`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ columns: null, projectDefault: null, canSetDefault: false, antetKeys: [] });
    expect(r.body.nameFields.map((f: { name: string }) => f.name)).toEqual(["Proje", "Disiplin", "Sıra"]);
    expect((await ayse.get(`${P()}/documents-columns`)).body.canSetDefault).toBe(true);
  });

  it("keeps each member's choice per project, in order, and leaves other preferences alone", async () => {
    await handle.db.update(users).set({ prefs: { language: "tr", documentsView: { hidden: ["size"], widths: { name: 300 } } } }).where(eq(users.email, "mehmet@cols.test"));
    const put = await mehmet.put(`${P()}/documents-columns`, { columns: ["nf:Disiplin", "version", "name", "nf:Disiplin", "antet:title"] });
    expect(put.status).toBe(200);
    expect(put.body.columns).toEqual(["nf:Disiplin", "version", "antet:title"]);
    expect((await mehmet.get(`${P()}/documents-columns`)).body.columns).toEqual(["nf:Disiplin", "version", "antet:title"]);
    // Another project and another member are untouched.
    expect((await mehmet.get(`/projects/${pid2}/documents-columns`)).body.columns).toBeNull();
    expect((await ayse.get(`${P()}/documents-columns`)).body.columns).toBeNull();
    await mehmet.put(`/projects/${pid2}/documents-columns`, { columns: ["size"] });
    expect((await mehmet.get(`${P()}/documents-columns`)).body.columns).toEqual(["nf:Disiplin", "version", "antet:title"]);
    const [row] = await handle.db.select({ prefs: users.prefs }).from(users).where(eq(users.email, "mehmet@cols.test"));
    expect(row!.prefs.language).toBe("tr");
    expect(row!.prefs.documentsView).toEqual({ hidden: ["size"], widths: { name: 300 } });
    expect(row!.prefs.documentsColumns).toEqual({ [pid]: ["nf:Disiplin", "version", "antet:title"], [pid2]: ["size"] });
    // Bad input.
    expect((await mehmet.put(`${P()}/documents-columns`, { columns: "version" })).status).toBe(400);
  });

  it("lets only project administrators set the project default; members see it", async () => {
    expect((await mehmet.put(`${P()}/documents-columns/default`, { columns: ["version"] })).status).toBe(403);
    expect((await mehmet.del(`${P()}/documents-columns/default`)).status).toBe(403);
    const put = await ayse.put(`${P()}/documents-columns/default`, { columns: ["status", "nf:Disiplin", "version"] });
    expect(put.status).toBe(200);
    expect((await mehmet.get(`${P()}/documents-columns`)).body.projectDefault).toEqual(["status", "nf:Disiplin", "version"]);
    expect((await mehmet.get(`/projects/${pid2}/documents-columns`)).body.projectDefault).toBeNull();
    // Other project settings stay.
    expect((await admin.get(`${P()}`)).status).toBe(200);
    // Forgetting the own choice falls back to the default (the page shows projectDefault when columns is null).
    expect((await mehmet.del(`${P()}/documents-columns`)).status).toBe(200);
    const after = (await mehmet.get(`${P()}/documents-columns`)).body;
    expect(after.columns).toBeNull();
    expect(after.projectDefault).toEqual(["status", "nf:Disiplin", "version"]);
    expect((await mehmet.get(`/projects/${pid2}/documents-columns`)).body.columns).toEqual(["size"]);
    expect((await ayse.del(`${P()}/documents-columns/default`)).status).toBe(200);
    expect((await mehmet.get(`${P()}/documents-columns`)).body.projectDefault).toBeNull();
  });

  it("adds naming fields, title block and first uploader to the listing only when asked", async () => {
    const plain = await ayse.get(`${P()}/folders/${folderId}/contents`);
    expect(plain.status).toBe(200);
    for (const f of plain.body.files) {
      expect(f).not.toHaveProperty("nameFields");
      expect(f).not.toHaveProperty("extraction");
      expect(f).not.toHaveProperty("createdByName");
    }
    // A title block read for the first file.
    const [first] = await handle.db.select().from(files).innerJoin(fileVersions, eq(fileVersions.fileId, files.id)).where(eq(files.name, "S02-ARC-001.pdf"));
    await handle.db.insert(docExtractions).values({
      versionId: first!.file_versions.id,
      projectId: pid,
      status: "done",
      antet: {
        page: 1,
        pageCount: 3,
        pageSize: { width: 1, height: 1 },
        region: null,
        fields: [
          { key: "title", label: "Pafta Adı", value: "Zemin kat planı", confidence: 0.9, source: "right", page: 1 },
          { key: "scale", label: "Ölçek", value: "1/50", confidence: 0.9, source: "right", page: 1 },
        ],
        pairs: [],
        revisionTable: [],
        codes: [],
        hasText: true,
        kind: "drawing",
      },
      effectiveRevision: "P02",
      warnings: [{ code: "revision_backwards", severity: "warn", message: "Geri gitti" }],
      pageCount: 3,
    });
    const full = await ayse.get(`${P()}/folders/${folderId}/contents?include=nameFields,antet,creator`);
    const byName = Object.fromEntries(full.body.files.map((f: { name: string }) => [f.name, f]));
    expect(byName["S02-ARC-001.pdf"].nameFields).toEqual({ Proje: "S02", Disiplin: "ARC", Sıra: "001" });
    expect(byName["S02-ARC-001.pdf"].createdByName).toBe("Admin");
    expect(byName["S02-ARC-001.pdf"].extraction).toEqual({
      status: "done",
      fields: { title: "Zemin kat planı", scale: "1/50" },
      effectiveRevision: "P02",
      warnings: [{ code: "revision_backwards", severity: "warn", message: "Geri gitti" }],
      pageCount: 3,
    });
    expect(byName["S02-STR-002.pdf"].extraction).toBeNull();
    // One include alone brings only its own data.
    const only = await ayse.get(`${P()}/folders/${folderId}/contents?include=nameFields`);
    expect(only.body.files[0]).toHaveProperty("nameFields");
    expect(only.body.files[0]).not.toHaveProperty("extraction");
    // The title-block keys seen in the project become columns.
    expect((await mehmet.get(`${P()}/documents-columns`)).body.antetKeys).toEqual(["scale", "title"]);
  });

  it("reads the title blocks of many versions in batches", async () => {
    const ids = Array.from({ length: 4500 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const queries: string[] = [];
    const db = new Proxy(handle.db, {
      get(target, prop, recv) {
        if (prop === "select") queries.push("select");
        return Reflect.get(target, prop, recv);
      },
    });
    expect((await extractionsByVersion(db, ids)).size).toBe(0);
    expect(queries).toHaveLength(3);
  });

  it("exports the shown columns in the given order to Excel", async () => {
    const r = await mehmet.post(`${P()}/documents/export`, {
      name: "Paftalar",
      columns: [{ title: "Disiplin" }, { title: "Ad", width: 40 }, { title: "Sürüm" }],
      rows: [
        ["ARC", "S02-ARC-001.pdf", 1],
        ["STR", "S02-STR-002.pdf", 2, "extra cell is dropped"],
      ],
    });
    expect(r.status).toBe(200);
    expect(String(r.headers["content-type"])).toContain("spreadsheetml");
    expect(String(r.headers["content-disposition"])).toContain("Paftalar.xlsx");
    expect(readXlsx(r.raw)).toEqual([
      ["Disiplin", "Ad", "Sürüm"],
      ["ARC", "S02-ARC-001.pdf", "1"],
      ["STR", "S02-STR-002.pdf", "2"],
    ]);
    expect((await mehmet.post(`${P()}/documents/export`, { name: "x", columns: [], rows: [] })).status).toBe(400);
  });
});
