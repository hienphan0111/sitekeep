/**
 * Approximate geometry of converted models (model/geometry.ts): the module's classifier reads each element of the
 * element index, the conversion job keeps the counts in the version's summary, and GET …/geometry gives the viewer
 * the approximate elements; versions counted before this get their count the first time it is asked. A stand-in
 * converter copies an IFC fixture shaped as rvt-rs writes its properties (RvtElementRecordGeometry).
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { geometryShare, type IfcSummary, type ModelGeometryDto } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { files, fileVersions, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { setModelFormats, type IndexedElement, type ModelFormat } from "../../src/files/model-formats.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, "../fixtures/revit-geometry.ifc");
const WALL = path.join(here, "../fixtures/sample-wall.ifc");
const PW = "Sifre-1234567";

const WALL_ID = "3vB2YO$MX4xv5uCqZZG05x";
const SLAB_ID = "1pPHnf7cXCpPsNEnQf8_6B";
const BEAM_ID = "2aBeamGeometry00000010";

let handle: DbHandle;
let app: FastifyInstance;
let jobs: JobQueue;
let dataDir: string;
let cookie: string;
let pid: string;
let folderId: string;

/** Connect's rule in short (sitekeep-connect server/model/rvt.ts rvtGeometry). */
const seen: IndexedElement[] = [];
function classify(el: IndexedElement): string | null {
  seen.push(el);
  const p = (k: string) => el.prop(`RvtElementRecordGeometry.${k}`);
  if (typeof p("BodySource") !== "string") return null;
  if (el.drawn === false) return "hidden";
  if (p("SavedMeshRefusal")) return "box";
  if (p("BodySource") === "partition_beam_axis" && !p("SectionShape")) return "beam_section";
  return "exact";
}

const withClassifier: ModelFormat = {
  extensions: ["rvt"],
  label: "Revit",
  async toIfc(input, output) {
    copyFileSync(readFileSync(input, "utf8").includes("plain") ? WALL : FIXTURE, output);
    return { format: "rvt", tool: "test-converter 1.0", sourceVersion: "2022", approximated: 2, hidden: 1, support: "experimental" };
  },
  geometry: classify,
};
/** The same module before it could tell (Connect ≤ 0.13.2). */
const { geometry: _none, ...withoutClassifier } = withClassifier;

async function call(method: "GET" | "POST", url: string) {
  return app.inject({ method, url: `/api/v1${url}`, headers: { cookie } });
}

async function upload(name: string, data: Buffer) {
  const form = new FormData();
  form.append("file", new Blob([data]), name);
  const req = new Request("http://x", { method: "POST", body: form });
  const res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${pid}/folders/${folderId}/files`,
    headers: { cookie, "content-type": req.headers.get("content-type")! },
    payload: Buffer.from(await req.arrayBuffer()),
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function latestOf(name: string) {
  const [row] = await handle.db
    .select({ v: fileVersions })
    .from(fileVersions)
    .innerJoin(files, eq(files.id, fileVersions.fileId))
    .where(eq(files.name, name))
    .orderBy(desc(fileVersions.version))
    .limit(1);
  return row!.v;
}

beforeAll(async () => {
  setModelFormats(() => [withClassifier]);
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-model-geometry-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs, secretKey: Buffer.alloc(32, 7) });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  cookie = `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  const p = JSON.parse((await app.inject({ method: "POST", url: "/api/v1/projects", headers: { cookie }, payload: { code: "GEO", name: "Geometri" } })).body);
  pid = p.id;
  folderId = JSON.parse((await call("GET", `/projects/${pid}/folders/${p.rootFolderId}/contents`)).body).folders[0].id;
});

afterAll(async () => {
  setModelFormats(() => []);
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("approximate geometry of converted models", () => {
  it("counts how the elements are drawn when the model is built, and keeps it in the summary", async () => {
    await upload("TUNEL.rvt", Buffer.from("revit bytes"));
    await jobs.drain();
    const v = await latestOf("TUNEL.rvt");
    expect(v.derivativeStatus, v.derivativeError ?? "").toBe("ready");
    // Wall exact; slab a box; joist with a rectangle for its section; void without a body (not in the share).
    expect(v.ifcSummary?.source?.geometry).toEqual({ exact: 1, approximate: 2, hidden: 1, byReason: { box: 1, beam_section: 1 } });
    expect(v.ifcSummary?.source).toMatchObject({ format: "rvt", approximated: 2, hidden: 1 });
    expect(geometryShare(v.ifcSummary)).toMatchObject({ percent: 33, level: "bad", exact: 1, approximate: 2 });
    // The classifier sees the index as it is: classes in upper case, booleans as web-ifc reads them, the body.
    const wall = seen.find((e) => e.prop("RvtElementRecordGeometry.BodySource") === "partition_wall_centreline")!;
    expect(wall.cls).toBe("IFCWALL");
    expect(wall.drawn).toBe(true);
    expect(["T", true, ".T."]).toContain(wall.prop("RvtElementRecordGeometry.ProfileResolved"));
    expect(seen.find((e) => e.cls === "IFCBUILDINGELEMENTPROXY")?.drawn).toBe(false);
  });

  it("gives the viewer the approximate elements with their reason", async () => {
    const v = await latestOf("TUNEL.rvt");
    const res = await call("GET", `/projects/${pid}/versions/${v.id}/geometry`);
    expect(res.statusCode, res.body).toBe(200);
    const dto = JSON.parse(res.body) as ModelGeometryDto;
    expect(dto.elements).toEqual({ [SLAB_ID]: "box", [BEAM_ID]: "beam_section" });
    expect(dto.elements[WALL_ID]).toBeUndefined();
    expect(dto.quality).toEqual({ exact: 1, approximate: 2, hidden: 1, byReason: { box: 1, beam_section: 1 } });
  });

  it("counts a version converted before this the first time it is asked, without converting it again", async () => {
    setModelFormats(() => [withoutClassifier]);
    await upload("ESKI.rvt", Buffer.from("revit bytes"));
    await jobs.drain();
    const before = await latestOf("ESKI.rvt");
    expect(before.derivativeStatus).toBe("ready");
    expect(before.ifcSummary?.source?.geometry).toBeUndefined();
    expect(geometryShare(before.ifcSummary)).toBeNull();
    // Without the classifier (an older Connect, or the module off) nothing is marked.
    const off = JSON.parse((await call("GET", `/projects/${pid}/versions/${before.id}/geometry`)).body) as ModelGeometryDto;
    expect(off).toEqual({ versionId: before.id, quality: null, elements: {} });

    setModelFormats(() => [withClassifier]);
    const res = await call("GET", `/projects/${pid}/versions/${before.id}/geometry`);
    expect(JSON.parse(res.body).elements).toEqual({ [SLAB_ID]: "box", [BEAM_ID]: "beam_section" });
    const after = await latestOf("ESKI.rvt");
    expect(after.ifcSummary?.source?.geometry).toEqual({ exact: 1, approximate: 2, hidden: 1, byReason: { box: 1, beam_section: 1 } });
    // Only the count was added: the rest of the summary and the model are the ones built before.
    const { source: s1, ...rest1 } = before.ifcSummary as IfcSummary;
    const { source: s2, ...rest2 } = after.ifcSummary as IfcSummary;
    expect(rest2).toEqual(rest1);
    expect({ ...s2, geometry: undefined }).toEqual({ ...s1, geometry: undefined });
    expect(after.derivativeKey).toBe(before.derivativeKey);
    expect(after.converter).toBe(before.converter);
  });

  it("marks nothing in IFC uploads and in models whose converter writes no such properties", async () => {
    await upload("Blok-A.ifc", readFileSync(WALL));
    await upload("DUZ.rvt", Buffer.from("plain revit bytes"));
    await jobs.drain();
    for (const name of ["Blok-A.ifc", "DUZ.rvt"]) {
      const v = await latestOf(name);
      expect(v.derivativeStatus).toBe("ready");
      expect(v.ifcSummary?.source?.geometry).toBeUndefined();
      const dto = JSON.parse((await call("GET", `/projects/${pid}/versions/${v.id}/geometry`)).body) as ModelGeometryDto;
      expect(dto).toEqual({ versionId: v.id, quality: null, elements: {} });
    }
  });
});
