import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { hasCoordinate } from "../helpers/modules.js"; // clash tests are the Coordinate module's
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cli from "../../src/modules/documents/cli.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { costRecords, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { testStorage } from "../helpers/test-storage.js";
import { parseIds } from "../../src/coordination/ids.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (n: string) => readFileSync(path.join(here, "../fixtures", n));

const WALL1 = "3vB2YO$MX4xv5uCqZZG0A1";
const WALL2 = "3vB2YO$MX4xv5uCqZZG0A2";
const SLAB = "1pPHnf7cXCpPsNEnQf8_A3";
const DUCT = "2DuctAaaaaaaaaaaaaaaB1";
const PIPE = "2PipeAaaaaaaaaaaaaaaB2";
const TRAY = "2TrayAaaaaaaaaaaaaaaB3";
const RING = "2RingAaaaaaaaaaaaaaaR1";
const NICK = "2NickAaaaaaaaaaaaaaaR2";
const HOLE = "2HoleAaaaaaaaaaaaaaaR3";

const IDS = `<?xml version="1.0" encoding="UTF-8"?>
<ids xmlns="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <info><title>ZAVM bilgi gereksinimleri</title></info>
  <specifications>
    <specification name="Duvar yangın dayanımı" ifcVersion="IFC2X3 IFC4">
      <applicability minOccurs="1" maxOccurs="unbounded">
        <entity><name><simpleValue>IFCWALL</simpleValue></name></entity>
      </applicability>
      <requirements>
        <property dataType="IFCLABEL" cardinality="required">
          <propertySet><simpleValue>Pset_WallCommon</simpleValue></propertySet>
          <baseName><simpleValue>FireRating</simpleValue></baseName>
          <value><xs:restriction base="xs:string"><xs:enumeration value="REI60"/><xs:enumeration value="REI90"/></xs:restriction></value>
        </property>
      </requirements>
    </specification>
    <specification name="Duvar adı" ifcVersion="IFC4">
      <applicability><entity><name><simpleValue>IFCWALL</simpleValue></name></entity></applicability>
      <requirements>
        <attribute cardinality="required">
          <name><simpleValue>Name</simpleValue></name>
          <value><xs:restriction><xs:pattern value="Duvar-\\d{2}"/></xs:restriction></value>
        </attribute>
      </requirements>
    </specification>
    <specification name="Döşeme dış mı" ifcVersion="IFC4">
      <applicability><entity><name><simpleValue>IFCSLAB</simpleValue></name></entity></applicability>
      <requirements>
        <property cardinality="required">
          <propertySet><simpleValue>Pset_SlabCommon</simpleValue></propertySet>
          <baseName><simpleValue>IsExternal</simpleValue></baseName>
        </property>
        <material cardinality="required"/>
      </requirements>
    </specification>
    <specification name="Dış duvarlar" ifcVersion="IFC4">
      <applicability>
        <entity><name><simpleValue>IFCWALL</simpleValue></name></entity>
        <property><propertySet><simpleValue>Pset_WallCommon</simpleValue></propertySet><baseName><simpleValue>IsExternal</simpleValue></baseName><value><simpleValue>true</simpleValue></value></property>
      </applicability>
      <requirements>
        <attribute cardinality="prohibited"><name><simpleValue>Description</simpleValue></name></attribute>
      </requirements>
    </specification>
    <specification name="Kapı yok" ifcVersion="IFC4">
      <applicability minOccurs="1"><entity><name><simpleValue>IFCDOOR</simpleValue></name></entity></applicability>
      <requirements/>
    </specification>
  </specifications>
</ids>`;

let handle: DbHandle;
let app: FastifyInstance;
let jobs: JobQueue;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-coord-"));
  handle = await openDb("memory://");
  const storage = await testStorage(dataDir);
  jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  await handle.db
    .insert(users)
    .values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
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
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, raw: res };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    put: (u: string, p: unknown) => call("PUT", u, p),
    del: (u: string) => call("DELETE", u),
    upload: async (url: string, list: { name: string; data: Buffer | string }[]) => {
      const form = new FormData();
      for (const f of list) form.append("file", new Blob([f.data]), f.name);
      const req = new Request("http://x", { method: "POST", body: form });
      const res = await app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { cookie, "content-type": req.headers.get("content-type")! },
        payload: Buffer.from(await req.arrayBuffer()),
      });
      return { status: res.statusCode, body: res.json() };
    },
  };
}

describe("IDS subset parser", () => {
  it("reads entity, attribute and property facets and flags unsupported ones", () => {
    const doc = parseIds(IDS);
    expect(doc.title).toBe("ZAVM bilgi gereksinimleri");
    expect(doc.specs).toHaveLength(5);
    expect(doc.specs[0]).toMatchObject({ name: "Duvar yangın dayanımı", ifcVersions: ["IFC2X3", "IFC4"], minOccurs: 1 });
    expect(doc.specs[0]!.requirements[0]).toMatchObject({ kind: "property", dataType: "IFCLABEL", value: { enumeration: ["REI60", "REI90"] } });
    expect(doc.specs[2]!.unsupported).toEqual(["gereksinim: malzeme"]);
    expect(() => parseIds("<foo/>")).toThrow(/IDS/);
    expect(() => parseIds("<ids><specifications>")).toThrow();
  });
});

describe("model coordination", () => {
  let admin: ReturnType<typeof api>;
  let adminCookie = "";
  let semih: ReturnType<typeof api>; // view only, no company assignment
  let murat: ReturnType<typeof api>; // view, member of the MEP company
  let osman: ReturnType<typeof api>; // member without folder access
  let projectId: string;
  let folderId: string;
  let mepCompanyId: string;
  const file: Record<string, string> = {};
  const version: Record<string, string> = {};
  let setId: string;
  let hardId: string;
  let clearId: string;
  let hardClashId: string;
  let groupId: string;

  async function upload(name: string, data: Buffer | string) {
    const up = await admin.upload(`/projects/${projectId}/folders/${folderId}/files`, [{ name, data }]);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const id = up.body.results[0].fileId as string;
    const f = await admin.get(`/projects/${projectId}/files/${id}`);
    return { fileId: id, versionId: f.body.latest.id as string };
  }

  async function runTest(testId: string, who = admin) {
    const r = await who.post(`/projects/${projectId}/clash-tests/${testId}/run`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe("queued");
    const t0 = Date.now();
    await jobs.drain();
    const ms = Date.now() - t0;
    const runs = await who.get(`/projects/${projectId}/clash-tests/${testId}/runs`);
    return { run: runs.body[0], ms };
  }

  it("sets up users, permissions and two intersecting IFC models", async () => {
    adminCookie = await login("admin@7d.test");
    admin = api(adminCookie);
    mepCompanyId = (await admin.post("/companies", { name: "Mekanik A.Ş." })).body.id;
    const ids: Record<string, string> = {};
    for (const [key, name, companyId] of [
      ["semih", "Semih", null],
      ["murat", "Murat", mepCompanyId],
      ["osman", "Osman", null],
    ] as const) {
      const u = await admin.post("/users", { email: `${key}@7d.test`, name, password: PW, companyId });
      expect(u.status, JSON.stringify(u.body)).toBe(200);
      ids[key] = u.body.id;
    }
    const p = await admin.post("/projects", { code: "KRD", name: "Koordinasyon" });
    projectId = p.body.id;
    const contents = await admin.get(`/projects/${projectId}/folders/${p.body.rootFolderId}/contents`);
    folderId = (await admin.post(`/projects/${projectId}/folders`, { parentId: contents.body.folders[0].id, name: "Modeller" })).body.id;
    for (const key of ["semih", "murat", "osman"])
      expect((await admin.post(`/projects/${projectId}/members`, { email: `${key}@7d.test` })).status).toBe(200);
    const perms = await admin.put(`/projects/${projectId}/folders/${folderId}/permissions`, {
      entries: [
        { subjectType: "user", subjectId: ids.semih, level: "view" },
        { subjectType: "user", subjectId: ids.murat, level: "view" },
      ],
    });
    expect(perms.status).toBe(200);
    semih = api(await login("semih@7d.test"));
    murat = api(await login("murat@7d.test"));
    osman = api(await login("osman@7d.test"));

    const arch = await upload("ARC-Model.ifc", fixture("coord-arch.ifc"));
    const mep = await upload("MEP-Model.ifc", fixture("coord-mep.ifc"));
    const ids2 = await upload("ZAVM-Gereksinimler.ids", IDS);
    file.arch = arch.fileId;
    file.mep = mep.fileId;
    file.ids = ids2.fileId;
    version.arch = arch.versionId;
    version.mep = mep.versionId;
    version.ids = ids2.versionId;
    await jobs.drain();
  });

  it("applies the project quality gate to the pinned IFC in both preview and start", async () => {
    const root = `/projects/${projectId}`;
    const apiPath = root + "/model-quality";
    const config = await admin.get(apiPath);
    expect(config.status).toBe(200);
    expect(config.body.rules.minimum).toBe(0);
    const body = { revision: 0, rules: { ...config.body.rules, minimum: 100,
      requirements: ["IFCWALL:Pset_WallCommon.FireRating"] } };
    expect((await semih.put(apiPath,body)).status).toBe(403);
    expect((await admin.put(apiPath,{...body,rules:{...body.rules,requirements:["invalid"]}})).status).toBe(400);
    expect((await admin.put(apiPath,body)).status).toBe(200);
    expect((await admin.put(apiPath,body)).status).toBe(409);
    const preflight = await admin.post(root + "/naming/validate", {
      folderId, names:["ARC-Model.ifc"], codes:{suitabilityCode:"S0",revisionCode:"P01.01"},
    });
    expect(preflight.body.preflight?.quality).toEqual(body.rules);
    const run = apiPath + "/" + version.arch;
    expect((await osman.post(run)).status).toBe(404);
    expect((await semih.post(apiPath + "/" + version.ids)).status).toBe(400);
    const report = await semih.post(run);
    expect(report.status,JSON.stringify(report.body)).toBe(200);
    expect(report.body.versionId).toBe(version.arch);
    expect(report.body.score).toBeLessThan(100);
    expect(report.body.checks.property).toEqual({total:2,failed:1});
    const template = await admin.post(root+"/workflow-templates", { name:"Quality",
      steps:[{name:"BIM",assignees:[{type:"role",id:"project_admin"}],rule:"any",days:0,outcomes:["approved"]}] });
    const start = {name:"QA",templateId:template.body.id,versionIds:[version.arch]};
    const preview = await admin.post(root+"/reviews/preview",start);
    expect(preview.body.ok,JSON.stringify(preview.body)).toBe(false);
    expect(preview.body.problems.join(" ")).toContain("ARC-Model.ifc");
    expect((await admin.post(root+"/reviews",start)).status).toBe(400);
    expect((await admin.post(root+"/reviews/preview",{...start,versionIds:[version.ids]})).body.ok).toBe(true);
    const running = await admin.post(root+"/reviews",{...start,versionIds:[version.ids]});
    expect(running.status).toBe(200);
    const extra = await admin.post(root+"/reviews/"+running.body.id+"/files",{ versionIds:[version.arch] });
    expect(extra.status).toBe(400);
    expect(JSON.stringify(extra.body)).toContain("ARC-Model.ifc");
    expect((await admin.put(apiPath,{revision:1,rules:{...config.body.rules,minimum:100}})).status).toBe(200);
    expect((await admin.post(run)).body.score).toBe(100);
    expect((await admin.post(root+"/reviews/preview",start)).body.ok).toBe(true);
    expect((await admin.put(apiPath,{revision:2,rules:config.body.rules})).status).toBe(200);
  });

  it("scans pinned IFC files across disciplines, excludes self clashes and protects results", async () => {
    const path = `/projects/${projectId}/ifc-scans`;
    const models = [{ versionId: version.arch, discipline: "A" }, { versionId: version.mep, discipline: "MEP" }];
    const body = { models, type: "hard", toleranceMm: 0 };
    const run = async (type: string, toleranceMm: number) => {
      const created = await semih.post(path, { ...body, type, toleranceMm });
      expect(created.status, JSON.stringify(created.body)).toBe(200);
      const url = path + "/" + created.body.id;
      await jobs.drain();
      const result = await admin.get(url);
      expect(result.body.status, result.body.error).toBe("done");
      expect((await osman.get(url)).status).toBe(404);
      return result.body;
    };
    const hard = await run("hard", 0);
    expect(hard.models.map((m: any) => m.versionId)).toEqual([version.arch, version.mep]);
    expect(hard.count).toBe(1);
    expect(hard.pairs).toHaveLength(1);
    expect(hard.pairs[0].distance).toBeCloseTo(-0.2, 3);
    expect(hard.pairs[0].point[0]).toBeCloseTo(2.5, 3);
    expect([hard.pairs[0].a.globalId, hard.pairs[0].b.globalId].sort()).toEqual([WALL1, DUCT].sort());
    const clear = await run("clearance", 50);
    expect(clear.pairs.some((c: any) => Math.abs(c.distance - 0.03) < 0.0001)).toBe(true);
    expect(clear.pairs.every((c: any) => c.a.model !== c.b.model)).toBe(true);
    expect((await run("hard", 210)).count).toBe(0);
    expect((await semih.get(path)).body).toHaveLength(3);
    expect((await osman.get(path)).body).toEqual([]);
    expect((await osman.post(path, body)).status).toBe(404);
    for (const patch of [
      { models: [models[0], models[0]] }, { models: [models[0], { versionId: version.ids, discipline: "S" }] },
      { type: "clearance" }, { toleranceMm: -1 }, { models: [models[0]] },
    ]) expect((await admin.post(path, { ...body, ...patch })).status).toBe(400);
  });

  it("creates model sets with latest / pinned versions and saved views", async () => {
    // Members without access to the files cannot build a set from them.
    expect(
      (await osman.post(`/projects/${projectId}/model-sets`, { name: "X", items: [{ fileId: file.arch, versionId: null }] })).status,
    ).toBe(404);
    // Only IFC files.
    expect(
      (await admin.post(`/projects/${projectId}/model-sets`, { name: "X", items: [{ fileId: file.ids, versionId: null }] })).status,
    ).toBe(400);
    const res = await admin.post(`/projects/${projectId}/model-sets`, {
      name: "Federasyon",
      items: [
        { fileId: file.arch, versionId: version.arch },
        { fileId: file.mep, versionId: null },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    setId = res.body.id;
    expect(res.body.items).toMatchObject([
      { fileId: file.arch, versionId: version.arch, resolvedVersionId: version.arch, fileName: "ARC-Model.ifc" },
      { fileId: file.mep, versionId: null, resolvedVersionId: version.mep, resolvedVersion: 1 },
    ]);
    // A pinned version must belong to the file.
    expect(
      (await admin.patch(`/projects/${projectId}/model-sets/${setId}`, { items: [{ fileId: file.arch, versionId: version.mep }] })).status,
    ).toBe(400);

    const view = await semih.post(`/projects/${projectId}/model-sets/${setId}/views`, {
      name: "Mekanik kırmızı",
      state: {
        camera: { position: [10, 10, 10], target: [2, 1, 0], projection: "perspective" },
        hiddenFileIds: [],
        rules: [{ classes: ["IfcDuctSegment"], action: "color", color: "#d92d20" }, { classes: ["IfcSlab"], action: "hide" }],
        sections: { planes: [{ origin: [0, 2, 0], normal: [0, 1, 0], enabled: false }] },
        measurements: [{ kind: "angle", points: [[1, 0, 0], [0, 0, 0], [0, 0, 1]], value: 90 }],
      },
    });
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    expect(view.body.state.sections.planes[0].enabled).toBe(false);
    expect(view.body.state.measurements[0].value).toBe(90);
    const set = await semih.get(`/projects/${projectId}/model-sets/${setId}`);
    expect(set.body.views).toHaveLength(1);
    expect(set.body.canEdit).toBe(false);
    expect((await semih.patch(`/projects/${projectId}/model-sets/${setId}`, { name: "Y" })).status).toBe(403);
    // Osman sees the set but not the files in it.
    const hidden = await osman.get(`/projects/${projectId}/model-sets/${setId}`);
    expect(hidden.body.items.every((i: { hidden?: boolean; fileName: string | null }) => i.hidden && i.fileName === null)).toBe(true);
  });

  it.skipIf(!hasCoordinate)("finds the hard clash between the wall and the duct, not touching elements", async () => {
    const res = await admin.post(`/projects/${projectId}/clash-tests`, {
      name: "Mimari × Mekanik (sert)",
      modelSetId: setId,
      selectionA: { fileIds: [file.arch], classes: ["IfcWall", "IfcSlab"] },
      selectionB: { fileIds: [file.mep], classes: [] },
      type: "hard",
      toleranceMm: 0,
      groupBy: "elementA",
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    hardId = res.body.id;
    // Selections must use files of the set.
    expect(
      (await admin.post(`/projects/${projectId}/clash-tests`, { ...res.body, name: "Z", selectionA: { fileIds: [file.ids], classes: [] } })).status,
    ).toBe(400);

    const { run, ms } = await runTest(hardId);
    expect(run.status, run.error).toBe("done");
    expect(run.stats).toMatchObject({ elementsA: 3, elementsB: 3, clashes: 1, new: 1, active: 0, resolved: 0 });
    console.log(`[perf] hard clash run on fixtures: ${ms} ms total, worker timings ${JSON.stringify(run.stats.timings)}, ${run.stats.triangles} triangles`);
    expect(run.versions.map((v: { versionId: string }) => v.versionId).sort()).toEqual([version.arch, version.mep].sort());

    const results = await admin.get(`/projects/${projectId}/clash-tests/${hardId}/results`);
    expect(results.status).toBe(200);
    expect(results.body.clashes).toHaveLength(1);
    const c = results.body.clashes[0];
    expect(c).toMatchObject({
      a: { globalId: WALL1, ifcClass: "IfcWall", name: "Duvar-01", storey: "Zemin Kat", versionId: version.arch },
      b: { globalId: DUCT, ifcClass: "IfcDuctSegment", system: "Havalandirma", versionId: version.mep },
      status: "new",
    });
    expect(c.distance).toBeCloseTo(-0.2, 3); // wall thickness = penetration
    expect(c.point[0]).toBeCloseTo(2.5, 3);
    expect(c.point[1]).toBeCloseTo(0.1, 3);
    expect(c.point[2]).toBeCloseTo(1.5, 3);
    hardClashId = c.id;
    expect(results.body.groups).toHaveLength(1);
    expect(results.body.groups[0]).toMatchObject({ title: "IfcWall Duvar-01", counts: { new: 1 } });
    groupId = results.body.groups[0].id;
    expect(results.body.byClassPair).toEqual([{ pair: "IfcWall × IfcDuctSegment", counts: { new: 1, active: 0, resolved: 0, approved: 0 } }]);

    // Same file, walls standing on the slab: touching is not a clash.
    const self = await admin.post(`/projects/${projectId}/clash-tests`, {
      name: "Duvar × Döşeme",
      modelSetId: setId,
      selectionA: { fileIds: [file.arch], classes: ["IfcWall"] },
      selectionB: { fileIds: [file.arch], classes: ["IfcSlab"] },
    });
    const selfRun = await runTest(self.body.id);
    expect(selfRun.run.stats).toMatchObject({ elementsA: 2, elementsB: 1, clashes: 0 });
  });

  it.skipIf(!hasCoordinate)("keeps clash ids stable across re-runs and carries the status", async () => {
    const { run } = await runTest(hardId);
    expect(run.stats).toMatchObject({ clashes: 1, new: 0, active: 1 });
    const results = await admin.get(`/projects/${projectId}/clash-tests/${hardId}/results`);
    expect(results.body.clashes.map((c: { id: string }) => c.id)).toEqual([hardClashId]);
    expect(results.body.clashes[0].status).toBe("active");
    expect(results.body.groups[0].id).toBe(groupId);
    // A running test cannot be queued twice.
    expect((await admin.post(`/projects/${projectId}/clash-tests/${hardId}/run`)).status).toBe(200);
    expect((await admin.post(`/projects/${projectId}/clash-tests/${hardId}/run`)).status).toBe(409);
    await jobs.drain();
  });

  it.skipIf(!hasCoordinate)("measures clearance (30 mm pipe, touching tray) with the tolerance", async () => {
    const res = await admin.post(`/projects/${projectId}/clash-tests`, {
      name: "Boşluk 50 mm",
      modelSetId: setId,
      selectionA: { fileIds: [file.arch], classes: ["IfcWall"] },
      selectionB: { fileIds: [file.mep], classes: [] },
      type: "clearance",
      toleranceMm: 50,
      groupBy: "classPair",
    });
    clearId = res.body.id;
    const { run } = await runTest(clearId);
    expect(run.status, run.error).toBe("done");
    const r = await admin.get(`/projects/${projectId}/clash-tests/${clearId}/results`);
    const byGuid = Object.fromEntries(r.body.clashes.map((c: { b: { globalId: string }; distance: number }) => [c.b.globalId, c.distance]));
    expect(Object.keys(byGuid).sort()).toEqual([DUCT, PIPE, TRAY].sort());
    expect(byGuid[PIPE]).toBeCloseTo(0.03, 4);
    expect(byGuid[TRAY]).toBeCloseTo(0, 6);
    expect(byGuid[DUCT]).toBeLessThan(0);
    expect(r.body.groups.map((g: { title: string }) => g.title).sort()).toEqual([
      "IfcWall × IfcCableCarrierSegment",
      "IfcWall × IfcDuctSegment",
      "IfcWall × IfcPipeSegment",
    ]);

    // 20 mm: the pipe (30 mm away) is fine now and becomes resolved.
    expect((await admin.patch(`/projects/${projectId}/clash-tests/${clearId}`, { toleranceMm: 20 })).status).toBe(200);
    const second = await runTest(clearId);
    expect(second.run.stats).toMatchObject({ clashes: 2, resolved: 1 });
    const r2 = await admin.get(`/projects/${projectId}/clash-tests/${clearId}/results`);
    const pipe = r2.body.clashes.find((c: { b: { globalId: string } }) => c.b.globalId === PIPE);
    expect(pipe.status).toBe("resolved");
    expect(pipe.id).toBe(byGuidId(r.body.clashes, PIPE));

    // Property filter: only walls with FireRating REI60 (Duvar-01).
    const prop = await admin.post(`/projects/${projectId}/clash-tests`, {
      name: "REI60 duvarlar",
      modelSetId: setId,
      selectionA: { fileIds: [file.arch], classes: ["ifcwall"], property: { pset: "Pset_WallCommon", name: "FireRating", value: "REI60" } },
      selectionB: { fileIds: [file.mep], classes: ["IfcDuctSegment"] },
    });
    const pr = await runTest(prop.body.id);
    expect(pr.run.stats).toMatchObject({ elementsA: 1, elementsB: 1, clashes: 1 });
  });

  it.skipIf(!hasCoordinate)("enforces who may change status, assign and see results", async () => {
    const url = `/projects/${projectId}/clash-tests/${hardId}`;
    expect((await osman.get(`${url}/results`)).status).toBe(404);
    expect((await osman.get(`/projects/${projectId}/clash-tests`)).body).toEqual([]);
    expect((await semih.get(`${url}/results`)).status).toBe(200);
    expect((await semih.patch(`${url}/clashes/${hardClashId}`, { status: "resolved" })).status).toBe(403);
    expect((await semih.patch(`${url}/groups/${groupId}`, { assignedCompanyId: mepCompanyId })).status).toBe(403);
    expect((await semih.post(`${url}/run`)).status).toBe(200); // viewers may re-run
    await jobs.drain();
    expect((await semih.del(url)).status).toBe(403);

    const assign = await admin.patch(`${url}/groups/${groupId}`, { assignedCompanyId: mepCompanyId });
    expect(assign.status).toBe(200);
    expect(assign.body).toMatchObject({ assignedCompanyName: "Mekanik A.Ş." });
    // The assigned company may mark its clashes, but approving is the coordinator's call.
    expect((await murat.patch(`${url}/clashes/${hardClashId}`, { status: "approved" })).status).toBe(403);
    const marked = await murat.patch(`${url}/clashes/${hardClashId}`, { status: "active" });
    expect(marked.status).toBe(200);
    expect((await murat.patch(`${url}/clashes/${hardClashId}`, { status: "new" })).status).toBe(400);
    const detail = await semih.get(`${url}/clashes/${hardClashId}`);
    expect(detail.body).toMatchObject({ id: hardClashId, group: { id: groupId, assignedCompanyId: mepCompanyId }, test: { canManage: false } });
  });

  it.skipIf(!hasCoordinate)("creates an issue from a clash group and links it", async () => {
    const url = `/projects/${projectId}/clash-tests/${hardId}/groups/${groupId}/issue`;
    const res = await semih.post(url, { priority: "high" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.title).toBe("Çakışma: IfcWall Duvar-01");
    const issue = await admin.get(`/projects/${projectId}/issues/${res.body.issueId}`);
    expect(issue.body).toMatchObject({ type: "Koordinasyon", priority: "high", assigneeCompanyId: mepCompanyId });
    expect(issue.body.viewpoint.selection.sort()).toEqual([DUCT, WALL1].sort());
    expect(issue.body.viewpoint.fileVersionIds.sort()).toEqual([version.arch, version.mep].sort());
    expect(issue.body.description).toContain("Duvar-01");
    const links = await semih.get(`/projects/${projectId}/issues/${res.body.issueId}/links`);
    expect(links.body).toHaveLength(1);
    expect(links.body[0]).toMatchObject({ kind: "clash_group", targetId: groupId, target: { clashTestId: hardId, fileName: "ARC-Model.ifc" } });
    expect((await osman.get(`/projects/${projectId}/issues/${res.body.issueId}/links`)).body).toEqual([]);
    expect((await semih.post(url, {})).status).toBe(409);
    const results = await admin.get(`/projects/${projectId}/clash-tests/${hardId}/results`);
    expect(results.body.groups[0]).toMatchObject({ issueId: res.body.issueId, issueNumber: res.body.number });
  });

  it.skipIf(!hasCoordinate)("marks the clash resolved when the duct is removed in a new version", async () => {
    const up = await admin.upload(`/projects/${projectId}/folders/${folderId}/files`, [{ name: "MEP-Model.ifc", data: fixture("coord-mep-v2.ifc") }]);
    expect(up.body.results[0].version).toBe(2);
    await jobs.drain();
    const set = await admin.get(`/projects/${projectId}/model-sets/${setId}`);
    expect(set.body.items[1]).toMatchObject({ versionId: null, resolvedVersion: 2 });
    const { run } = await runTest(hardId);
    expect(run.stats).toMatchObject({ clashes: 0, resolved: 1 });
    const results = await admin.get(`/projects/${projectId}/clash-tests/${hardId}/results`);
    expect(results.body.clashes).toHaveLength(1);
    expect(results.body.clashes[0]).toMatchObject({ id: hardClashId, status: "resolved" });
    expect(results.body.test.counts).toEqual({ new: 0, active: 0, resolved: 1, approved: 0 });
    // The group (with its issue and assignment) stays.
    expect(results.body.groups[0]).toMatchObject({ id: groupId, counts: { resolved: 1 } });
  });

  it.skipIf(!hasCoordinate)("summarises statistics deterministically when no AI provider is configured", async () => {
    const res = await semih.post(`/projects/${projectId}/clash-tests/${clearId}/summary`);
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("deterministic");
    expect(res.body.stats.totals).toEqual({ new: 0, active: 2, resolved: 1, approved: 0 });
    expect(res.body.stats.byClassPair[0].pair).toMatch(/^IfcWall × /);
    expect(res.body.summary).toContain("«Boşluk 50 mm»");
    expect(res.body.summary).toContain("2 açık");
  });

  it.skipIf(!hasCoordinate)("fails a run with a clear message when limits are exceeded", async () => {
    process.env.CLASH_MAX_ELEMENTS = "1";
    try {
      const { run } = await runTest(clearId);
      expect(run.status).toBe("failed");
      expect(run.error).toMatch(/çok fazla eleman/);
      // Stored as key + parameters: an English reader gets it in English (#289).
      const en = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/clash-tests/${clearId}/runs`, headers: { cookie: adminCookie, "x-sitekeep-language": "en" } });
      expect(en.json()[0].error).toMatch(/^Too many elements in the selection/);
    } finally {
      delete process.env.CLASH_MAX_ELEMENTS;
    }
    // Earlier results are untouched by the failed run.
    const r = await admin.get(`/projects/${projectId}/clash-tests/${clearId}/results`);
    expect(r.body.clashes).toHaveLength(3);
    // Storey groups: the title follows the reader's language (#289).
    expect((await admin.patch(`/projects/${projectId}/clash-tests/${clearId}`, { groupBy: "storey" })).status).toBe(200);
    expect((await runTest(clearId)).run.status).toBe("done");
    const groupsIn = async (lang: string) =>
      ((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/clash-tests/${clearId}/results`, headers: { cookie: adminCookie, "x-sitekeep-language": lang } })).json().groups as { title: string }[]).map((g) => g.title);
    expect(await groupsIn("tr")).toContain("Kat: Zemin Kat");
    expect(await groupsIn("en")).toContain("Storey: Zemin Kat");
    expect((await admin.patch(`/projects/${projectId}/clash-tests/${clearId}`, { groupBy: "classPair" })).status).toBe(200);
  });

  it("checks an IFC version against an IDS file and exports the report", async () => {
    expect((await admin.post(`/projects/${projectId}/ids-reports`, { idsVersionId: version.arch, ifcVersionId: version.arch })).status).toBe(400);
    expect((await osman.post(`/projects/${projectId}/ids-reports`, { idsVersionId: version.ids, ifcVersionId: version.arch })).status).toBe(404);
    const res = await semih.post(`/projects/${projectId}/ids-reports`, { idsVersionId: version.ids, ifcVersionId: version.arch });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.status).toBe("queued");
    const t0 = Date.now();
    await jobs.drain();
    console.log(`[perf] IDS check on fixture: ${Date.now() - t0} ms`);
    const rep = await semih.get(`/projects/${projectId}/ids-reports/${res.body.id}`);
    expect(rep.body.status, rep.body.error).toBe("done");
    expect(rep.body.title).toBe("ZAVM bilgi gereksinimleri");
    const spec = (name: string) => rep.body.specs.find((s: { name: string }) => s.name === name);
    expect(spec("Duvar yangın dayanımı")).toMatchObject({ status: "fail", applicable: 2, passed: 1, failed: 1 });
    expect(spec("Duvar yangın dayanımı").failures[0]).toMatchObject({ globalId: WALL2, ifcClass: "IFCWALL", name: "Duvar-02" });
    expect(spec("Duvar yangın dayanımı").failures[0].reasons[0]).toMatch(/FireRating/);
    expect(spec("Duvar adı")).toMatchObject({ status: "pass", applicable: 2, passed: 2 });
    expect(spec("Döşeme dış mı")).toMatchObject({ status: "fail", applicable: 1, failed: 1 });
    expect(spec("Döşeme dış mı").failures[0].globalId).toBe(SLAB);
    expect(spec("Döşeme dış mı").note).toMatch(/malzeme/);
    expect(spec("Dış duvarlar")).toMatchObject({ status: "pass", applicable: 1 });
    expect(spec("Kapı yok")).toMatchObject({ status: "fail", applicable: 0 });
    expect(rep.body.totals).toMatchObject({ specs: 5, passed: 2, failed: 3, skipped: 0 });

    const csv = await semih.get(`/projects/${projectId}/ids-reports/${res.body.id}/csv`);
    expect(csv.status).toBe(200);
    expect(String(csv.raw.headers["content-type"])).toMatch(/text\/csv/);
    expect(csv.raw.body).toContain(WALL2);
    expect(csv.raw.body).toContain("Kaldı");
    expect((await osman.get(`/projects/${projectId}/ids-reports/${res.body.id}`)).status).toBe(404);
    const list = await semih.get(`/projects/${projectId}/ids-reports`);
    expect(list.body.map((r: { id: string }) => r.id)).toEqual([res.body.id]);
    expect((await osman.get(`/projects/${projectId}/ids-reports`)).body).toEqual([]);
  });

  it.skipIf(!hasCoordinate)("reports a 5 mm nick into a ring and ignores the wall standing in the hole", async () => {
    const ring = await upload("Halka.ifc", fixture("coord-ring.ifc"));
    const set = await admin.post(`/projects/${projectId}/model-sets`, {
      name: "Halka",
      items: [{ fileId: ring.fileId, versionId: ring.versionId }],
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    const created = await admin.post(`/projects/${projectId}/clash-tests`, {
      name: "Halka kendi içinde",
      modelSetId: set.body.id,
      selectionA: { fileIds: [ring.fileId], classes: [] },
      selectionB: { fileIds: [ring.fileId], classes: [] },
      type: "hard",
      toleranceMm: 0,
      groupBy: "elementA",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const { run } = await runTest(created.body.id);
    expect(run.status, run.error).toBe("done");
    expect(run.stats).toMatchObject({ elementsA: 3, elementsB: 3, clashes: 1 });
    const results = await admin.get(`/projects/${projectId}/clash-tests/${created.body.id}/results`);
    expect(results.body.clashes).toHaveLength(1);
    const c = results.body.clashes[0];
    expect([c.a.globalId, c.b.globalId].sort()).toEqual([NICK, RING].sort());
    expect(c.distance).toBeCloseTo(-0.005, 3);
    expect(c.distance).toBeGreaterThan(-0.02);
    expect(results.body.clashes.some((x: { a: { globalId: string }; b: { globalId: string } }) => x.a.globalId === HOLE || x.b.globalId === HOLE)).toBe(false);
  });

  it("follows only opted-in scans, pins V2, stops on request and guards duplicate issues", async () => {
    const path = `/projects/${projectId}/ifc-scans`;
    const mep = await upload("tracked.ifc", fixture("coord-mep.ifc"));
    const body = { type: "clearance", toleranceMm: 50, models: [
      { versionId: version.arch, discipline: "A" }, { versionId: mep.versionId, discipline: "MEP" },
    ] };
    const baseline = (await admin.post(path, body)).body;
    await jobs.drain();
    const watch = path + "/" + baseline.id + "/watch";
    expect((await semih.patch(watch, { enabled: true })).status).toBe(403);
    expect((await admin.patch(watch, { enabled: true })).status).toBe(200);
    const latest = await upload("tracked.ifc", fixture("coord-mep-v2.ifc"));
    await jobs.drain();
    const tracked = async () => (await admin.get(path)).body.filter((r: any) => r.autoSourceId === baseline.id);
    const [run] = await tracked();
    expect(run).toMatchObject({ status: "done", count: 2, type: "clearance", toleranceMm: 50 });
    expect(run.models[1].versionId).toBe(latest.versionId);
    expect((await admin.get(path + "/" + baseline.id)).body.count).toBe(3);
    expect((await osman.get(path + "/" + run.id)).status).toBe(404);
    const issuePath = `/projects/${projectId}/issues`;
    const create = (versions: string[], selection: string[]) => admin.post(issuePath, {
      title: "Coordination", labels: ["NNI-IFC"],
      viewpoint: { fileVersionIds: versions, selection, camera: { position: [1, 2, 3], target: [0, 0, 0], projection: "perspective" } },
    });
    const pair = () => create([version.arch!, mep.versionId], [WALL1, PIPE]);
    const statuses = await Promise.all([pair(), pair()]);
    expect(statuses.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await create([latest.versionId, version.arch!], [PIPE, WALL1])).status).toBe(409);
    expect((await create([latest.versionId, version.arch!], [TRAY, WALL1])).status).toBe(200);
    expect((await admin.patch(watch, { enabled: false })).status).toBe(200);
    await upload("tracked.ifc", fixture("coord-mep.ifc"));
    await jobs.drain();
    expect(await tracked()).toHaveLength(1);
  });

  it("applies per-discipline tolerances, skips disabled cells and checks exclusions", async () => {
    const path = `/projects/${projectId}/ifc-scans`;
    const alt = await upload("another-duct.ifc", fixture("coord-mep.ifc"));
    await jobs.drain();
    const models = [{versionId:version.arch,discipline:"A",companyId:mepCompanyId},
      {versionId:version.mep,discipline:"MEP"},{versionId:alt.versionId,discipline:"S"}];
    const body = {models, type:"clearance",toleranceMm:10, matrix:{"A/MEP":50,"S/MEP":null}};
    for (const matrix of [{"M/A":1},{"A/MEP":0},{"A/MEP":null,"A/S":null,"S/MEP":null}])
      expect((await admin.post(path,{...body,matrix})).status).toBe(400);
    const orgs=await admin.post(`/projects/${projectId}/companies`,{name:"Scan designer"});
    models[0]!.companyId=orgs.body.find((c:any)=>c.name==="Scan designer").id;
    const created=await admin.post(path,body);
    expect(created.status,JSON.stringify(created.body)).toBe(200);
    await jobs.drain();
    const url=path+"/"+created.body.id;
    const report=(await admin.get(url)).body;
    expect(report.status,report.error).toBe("done");
    expect(report.models[0].companyId).toBe(models[0]!.companyId);
    expect(report.matrix).toEqual(body.matrix);
    expect(report.count).toBe(5);
    expect(report.models.map((m:any)=>m.elementCount)).toEqual([3,3,3]);
    const codes=report.pairs.map((p:any)=>[p.a.model,p.b.model].sort().join(""));
    expect(codes.sort()).toEqual(["01","01","01","02","02"]);
    const decide = url+"/pairs/0/decision";
    const value = {status:"accepted",reason:"Confirmed opening",revision:0};
    expect((await osman.post(decide,value)).status).toBe(404);
    expect((await semih.post(decide,value)).status).toBe(403);
    expect((await admin.post(decide,{...value,reason:" "})).status).toBe(400);
    expect((await admin.post(decide,value)).status).toBe(200);
    expect((await admin.post(decide,value)).status).toBe(409);
    expect((await admin.post(decide,{...value,revision:1,status:"excluded"})).status).toBe(200);
    expect((await admin.post(decide,{...value,revision:2,status:"open"})).status).toBe(200);
    expect((await semih.get(url)).body.decisions.map((d:any)=>d.status)).toEqual(["accepted","excluded","open"]);
    const analyze=url+"/pairs/0/analyze";
    const send=vi.spyOn(cli,"cliAnswer").mockResolvedValue("Review clearance [1]");
    vi.stubEnv("HOST","127.0.0.1");
    vi.stubEnv("NNI_CLI_EMAIL","admin@7d.test");
    try {
      expect((await osman.post(analyze,{provider:"codex"})).status).toBe(404);
      expect((await semih.post(analyze,{provider:"claude"})).body.state).toBe("blocked");
      const preview=(await admin.post(analyze,{provider:"codex"})).body;
      expect(preview.state).toBe("preview");
      expect(preview.preview.evidence).toHaveLength(2);
      const confirmation=preview.confirmation;
      expect((await admin.post(analyze,{provider:"claude",confirmation})).body.state).toBe("preview");
      expect(send).not.toHaveBeenCalled();
      expect((await admin.post(analyze,{provider:"codex",confirmation})).body.state).toBe("answered");
      const second=(await admin.post(analyze,{provider:"claude"})).body;
      expect((await admin.post(analyze,{provider:"claude",confirmation:second.confirmation})).body.state).toBe("answered");
      expect(send.mock.calls.map(call=>call[0])).toEqual(["codex","claude"]);
    } finally {send.mockRestore();vi.unstubAllEnvs();}
  });

  it("compares one IFC by revision, measures impacts and confirms only a redacted CLI preview", async()=>{
    const root="/projects/"+projectId;
    const sample=fixture("coord-arch.ifc").toString();
    const name="DA01-TK-ZZ-01-M3-A-0007.ifc";
    const a=await upload(name,sample);
    const revised=sample.replace("5.,0.2);","6.,0.2);").replace("'REI60'","'REI90'")
      .replace("2.5,0.1,0.","3.5,0.1,0.").replace(WALL2,"3vB2YO$MX4xv5uCqZZG0A3");
    const b=await upload(name,revised);
    const next=await upload(name,revised.replace("Zemin Kat","Level 01"));
    await jobs.drain();
    const path=root+"/compare/impact";
    const url=path+"?from="+a.versionId+"&to="+b.versionId;
    const r=await semih.get(url);
    expect(r.status,JSON.stringify(r.body).slice(0,300)).toBe(200);
    const result=r.body;
    expect(result.from.versionId).toBe(a.versionId);
    expect(result.to.versionId).toBe(b.versionId);
    expect(result.rows.map((x:any)=>x.kind).sort()).toEqual(["added","changed","removed"]);
    const wall=result.rows.find((x:any)=>x.guid===WALL1);
    expect(wall).toMatchObject({geometry:true,placement:true,properties:true,ambiguous:false,discipline:"A"});
    expect(wall.after.volume-wall.before.volume).toBeCloseTo(0.6,3);
    expect(result.totals[0]).toMatchObject({discipline:"A",storey:"Zemin Kat",before:{count:3,volumeCount:3},after:{count:3,volumeCount:3}});
    expect((await admin.get(url+"&discipline=S")).body.totals[0].discipline).toBe("S");
    expect((await admin.get(url+"&discipline=BAD")).status).toBe(400);
    expect((await osman.get(url)).status).toBe(404);
    for (const [from,to] of [[a.versionId,a.versionId],[b.versionId,a.versionId],[version.arch,b.versionId]]) {
      expect((await admin.get(path+"?from="+from+"&to="+to)).status).toBe(400);
    }
    const move="?from="+b.versionId+"&to="+next.versionId;
    expect((await semih.get(root+"/compare"+move)).body.changed).toHaveLength(3);
    const moved=(await semih.get(path+move)).body;
    expect(moved.rows).toHaveLength(3);
    expect(moved.totals).toHaveLength(2);
    const material=revised.replace("Zemin Kat","Level 01").replace("#140=",
      "#301=IFCMATERIAL('Concrete',$,$);\n#302=IFCRELASSOCIATESMATERIAL('0dQs4Pmf1EBhmnvQ1EJsB9',#5,$,$,(#107),#301);\n#140=");
    const mat=await upload(name,material);
    await jobs.drain();
    const rel=(await semih.get(path+"?from="+next.versionId+"&to="+mat.versionId)).body;
    expect(rel.rows).toHaveLength(1);
    expect(rel.rows[0]).toMatchObject({guid:WALL1,geometry:false,placement:false,properties:true});
    const ana=path+"/"+a.versionId+"/"+b.versionId+"/auto/analyze";
    const send=vi.spyOn(cli,"cliAnswer").mockResolvedValue("Review the changed opening [1]");
    vi.stubEnv("HOST","127.0.0.1");
    vi.stubEnv("NNI_CLI_EMAIL","admin@7d.test");
    try {
      expect((await osman.post(ana,{provider:"codex"})).status).toBe(404);
      expect((await semih.post(ana,{provider:"claude"})).body.state).toBe("blocked");
      const first=(await admin.post(ana,{provider:"codex"})).body;
      expect(first.state).toBe("preview");
      const evidence=JSON.stringify(first.preview);
      expect(evidence).toContain("FireRating");
      for(const secret of [WALL1,WALL2,name,a.versionId,b.versionId])expect(evidence).not.toContain(secret);
      const other=(await admin.post(ana,{provider:"claude",confirmation:first.confirmation})).body;
      expect(other.state).toBe("preview");
      expect((await admin.post(ana.replace("/auto/","/S/"),{provider:"codex",confirmation:first.confirmation})).body.state).toBe("preview");
      expect(send).not.toHaveBeenCalled();
      for(const [provider,confirmation] of [["codex",first.confirmation],["claude",other.confirmation]]) {
        expect((await admin.post(ana,{provider,confirmation})).body.state).toBe("answered");
      }
      expect(send).toHaveBeenCalledTimes(2);
    } finally {send.mockRestore();vi.unstubAllEnvs();}
    const bad=await upload(name,sample.replace(WALL2,WALL1));
    await jobs.drain();
    const duplicate=(await admin.get(path+"?from="+a.versionId+"&to="+bad.versionId)).body;
    expect(duplicate.excludedIds).toBeGreaterThan(0);
    expect(duplicate.rows.every((x:any)=>x.guid!==WALL1||x.ambiguous)).toBe(true);
  });

  // Give each workflow its own policy, files and folder grants. The standard test
  // users still have their original access in the coordination project.
  async function designProject(code: string) {
    const project = await admin.post("/projects", { code, name: "IFC " + code });
    expect(project.status).toBe(200);
    const root = "/projects/" + project.body.id;
    const base = root + "/design-changes";
    const folder = async (name:string) => (await admin.post(root+"/folders", {parentId:project.body.rootFolderId,name})).body.id;
    const models = await folder("Models");
    const drawings = await folder("Drawings");
    for (const name of ["semih","murat","osman"])
      expect((await admin.post(root + "/members", {email:name+"@7d.test"})).status).toBe(200);
    const members = (await admin.get(root + "/members")).body;
    const id = (name:string):string => members.find((m:{name:string})=>m.name===name).userId;
    const approverIds = [id("Semih"),id("Murat")];
    async function grant(folderId:string, viewers:string[],level:"view"|"none"="view") {
      const rights = await admin.put(root+"/folders/"+folderId+"/permissions", {
        mode:"replace",entries:viewers.map(subjectId=>({subjectType:"user",subjectId,level})),
      });
      expect(rights.status).toBe(200);
    }
    await grant(models,approverIds);
    await grant(drawings,approverIds);
    const fileName = "DA01-TK-ZZ-01-M3-A-0001.ifc";
    const drawingName = "A-101.pdf";
    async function publish(data:string, name=fileName):Promise<string> {
      const folderId = name===drawingName ? drawings : models;
      const up = await admin.upload(root+"/folders/"+folderId+"/files",[{name,data}]);
      expect(up.status,JSON.stringify(up.body)).toBe(200);
      const f = await admin.get(root+"/files/"+up.body.results[0].fileId);
      return f.body.latest.id;
    }
    const sample = fixture("coord-arch.ifc").toString();
    const newWall = "3vB2YO$MX4xv5uCqZZG0A3";
    const revised = sample.replace("'REI60'","'REI90'").replace(WALL2,newWall);
    const from = await publish(sample);
    const to = await publish(revised);
    const drawing = await publish("%PDF-1.4\n%%EOF",drawingName);
    await jobs.drain();
    const body = {
      from,to,revision:1,title:"Tường ngăn cháy",justification:"Đổi cấp chịu lửa",disciplines:["A","MEP"],
      drawingVersionIds:[drawing],ownerId:id("Murat"),dueDate:"2099-01-01",costVnd:12500000,days:-2,
      impact:"Kiểm tra vị trí lỗ xuyên tường",guids:[WALL1,WALL2,newWall],
    };
    return {root,base,approverIds,id,body,publish,revised,drawing,drawingName,newWall,grant,drawings,models};
  }

  it("design change requests validate the policy and pinned scope, preserve rejected and withdrawn history", async () => {
    const {base,approverIds,body,id,drawing,grant,drawings,models} = await designProject("DC01");
    const policy = base+"/policy";
    const options = await admin.get(base+"/options");
    expect(options.status,JSON.stringify(options.body)).toBe(200);
    expect(options.body).toMatchObject({admin:true,revision:0,approvers:[]});
    expect(options.body.drawings).toContainEqual(expect.objectContaining({versionId:drawing}));
    expect((await osman.get(base+"/options")).body.drawings).toEqual([]);
    const config = {revision:0,approverIds};
    expect((await semih.put(policy,config)).status).toBe(403);
    for (const ids of [[],[id("Semih"),id("Semih")],[crypto.randomUUID()]])
      expect((await admin.put(policy,{...config,approverIds:ids})).status).toBe(400);
    expect((await admin.put(policy,{...config,approverIds:[options.body.userId]})).body.revision).toBe(1);
    expect((await admin.post(base,body)).status).toBe(400); // no self-approval
    expect((await admin.put(policy,config)).status).toBe(409);
    expect((await admin.put(policy,{...config,revision:1})).body.revision).toBe(2);
    expect((await admin.post(base,body)).status).toBe(409);
    const request = {...body,revision:2,costVnd:null,days:null};
    expect((await semih.post(base,request)).status).toBe(403);
    expect((await admin.get(base+"/options?register=1")).body.drawings).toEqual([]);
    expect((await semih.get(base+"/options?versionId="+body.to)).status).toBe(403);
    expect((await admin.get(base+"/options?versionId="+body.from)).status).toBe(409);
    expect((await admin.get(base+"/options?versionId="+body.to)).body.drawings).toHaveLength(1);
    for (const invalid of [
      {guids:[]},{guids:[SLAB]},{guids:[WALL1,WALL1]},{guids:["bad"]},
      {ownerId:crypto.randomUUID()},{ownerId:id("Osman")},{drawingVersionIds:[body.from]},
      {costVnd:1.5},{days:0.25},{dueDate:"2099-02-31"},{impact:" "},
    ]) {
      const r = await admin.post(base,{...request,...invalid});
      expect(r.status,JSON.stringify(invalid)).toBe(400);
    }
    expect((await admin.get(base)).body).toHaveLength(0);
    const created = await admin.post(base,request);
    expect(created.status,JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({status:"review",step:0,revision:1,costVnd:null,days:null});
    const url = base+"/"+created.body.id;
    // An unrelated viewer cannot see the estimate, even with access to both source files.
    await grant(models,[...approverIds,id("Osman")]);
    await grant(drawings,[...approverIds,id("Osman")]);
    expect((await osman.get(base+"/options")).body.drawings).toHaveLength(1);
    expect((await osman.get(base)).body).toHaveLength(0);
    expect((await osman.get(url)).status).toBe(404);
    const action = url+"/action";
    const reject = {revision:1,action:"reject",note:"Bổ sung bản vẽ"};
    expect((await osman.post(action,reject)).status).toBe(404);
    expect((await semih.post(action,{...reject,note:"  "})).status).toBe(400);
    expect((await murat.post(action,{...reject,action:"withdraw"})).status).toBe(403);
    expect((await semih.post(action,reject)).body).toMatchObject({status:"rejected",revision:2});
    expect((await semih.post(action,{...reject,revision:2,action:"approve"})).status).toBe(409);
    expect((await admin.get(url)).body.events).toHaveLength(2);
    const second = await admin.post(base,{...request,title:"Điều chỉnh bản vẽ"});
    expect(second.status).toBe(200);
    const withdrawn = await admin.post(base+"/"+second.body.id+"/action",{revision:1,action:"withdraw",note:"Tạm dừng"});
    expect(withdrawn.body).toMatchObject({status:"withdrawn",revision:2});
    expect((await admin.get(base)).body).toHaveLength(2);
  });

  it("design change approvals are sequential and pinned, requiring fresh IFC evidence before closure", async () => {
    const {base,approverIds,body,publish,revised,drawing,drawingName,newWall,grant,drawings} = await designProject("DC02");
    expect((await admin.put(base+"/policy",{revision:0,approverIds})).status).toBe(200);
    const created = await admin.post(base,body);
    expect(created.status,JSON.stringify(created.body)).toBe(200);
    const url = base+"/"+created.body.id;
    const action = url+"/action";
    const approve = {revision:1,action:"approve",note:"Đã kiểm tra bản vẽ"};
    const close = {action:"close",note:"Đối chiếu đạt"};
    const verify = {action:"verify",note:"Kiểm tra bản IFC mới"};
    expect(created.body).toMatchObject({
      status:"review",revision:1,step:0,owner:{id:body.ownerId,company:"Mekanik A.Ş."},costVnd:12500000,days:-2,
      drawings:[{versionId:drawing}],verification:null,
    });
    expect(created.body.targets).toHaveLength(3);
    for (const [guid,kind] of [[WALL1,"changed"],[WALL2,"removed"],[newWall,"added"]])
      expect(created.body.targets).toContainEqual(expect.objectContaining({guid,kind}));

    // Changing the project policy and the drawing must not rewrite a submitted request.
    expect((await admin.put(base+"/policy",{revision:1,approverIds:[...approverIds].reverse()})).status).toBe(200);
    expect(await publish("%PDF-1.4\n%v2\n%%EOF",drawingName)).not.toBe(drawing);
    const pinned = (await semih.get(url)).body;
    expect(pinned.approvers.map((u:{id:string})=>u.id)).toEqual(approverIds);
    expect(pinned.drawings[0].versionId).toBe(drawing);
    expect(pinned.actions).toEqual(["approve","reject"]);
    expect((await admin.post(base,{...body,revision:2})).status).toBe(400); // stale drawing
    expect((await murat.post(action,approve)).status).toBe(403);
    expect((await admin.post(action,approve)).status).toBe(403);
    const race = await Promise.all([semih.post(action,approve),semih.post(action,approve)]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    expect((await admin.get(url)).body).toMatchObject({status:"review",step:1,revision:2});
    expect((await semih.post(action,{...approve,revision:2})).status).toBe(403);
    expect((await murat.post(action,{...approve,revision:2})).body).toMatchObject({status:"approved",revision:3});
    expect((await admin.post(action,{...close,revision:3})).status).toBe(409);

    const changed = await publish(revised.replace("'REI90'","'REI30'"));
    await jobs.drain();
    const inspect = {...verify,revision:3,versionId:changed};
    expect((await semih.post(action,inspect)).status).toBe(403);
    const failed = await murat.post(action,inspect);
    expect(failed.body).toMatchObject({status:"approved",revision:4,verification:{versionId:changed}});
    expect(failed.body.verification.results).toContainEqual(expect.objectContaining({guid:WALL1,result:"different"}));
    expect((await admin.post(action,{...close,revision:4})).status).toBe(409);

    const next = await publish(revised.replaceAll("Doseme-01","S-01"));
    await jobs.drain();
    const matched = await murat.post(action,{...verify,revision:4,versionId:next});
    expect(matched.body).toMatchObject({status:"approved",revision:5,verification:{versionId:next,version:4}});
    expect(matched.body.verification.results.map((r:{result:string})=>r.result)).toEqual(["matched","matched","matched"]);
    const latest = await publish(revised.replaceAll("Doseme-01","S-02"));
    await jobs.drain();
    expect((await admin.post(action,{...close,revision:5})).status).toBe(409);
    expect((await murat.post(action,{...verify,revision:5,versionId:next})).status).toBe(409);
    expect((await murat.post(action,{...verify,revision:5,versionId:latest})).body.verification.versionId).toBe(latest);
    expect((await semih.post(action,{...close,revision:6})).status).toBe(403);
    expect((await murat.post(action,{...close,revision:6})).body).toMatchObject({status:"closed",revision:7});
    expect((await admin.post(action,{...close,revision:7})).status).toBe(409);
    const final = (await admin.get(url)).body;
    expect(final.events.map((e:{action:string})=>e.action)).toEqual(["submitted","approve","approve","verify","verify","verify","close"]);
    expect(final.events[1].actor.id).toBe(approverIds[0]);
    expect(final.events[2].actor).toMatchObject({id:approverIds[1],company:"Mekanik A.Ş."});
    expect(final.events[3].verification.versionId).toBe(changed);
    expect(final.events[4].verification.versionId).toBe(next);
    expect(final.events[5].verification.versionId).toBe(latest);
    expect(final.drawings[0].versionId).toBe(drawing);
    expect(final.actions).toEqual([]);
    expect((await admin.post(base,{...body,revision:2,drawingVersionIds:[]})).status).toBe(409); // superseded model
    // Losing access to the drawing must also hide the linked request, even with IFC access.
    expect((await semih.get(base)).body).toHaveLength(1);
    await grant(drawings,[approverIds[0]!],"none");
    expect((await semih.get(base+"/options")).body.drawings).toEqual([]);
    expect((await semih.get(base)).body).toHaveLength(0);
    expect((await semih.get(url)).status).toBe(404);
    expect((await murat.get(url)).status).toBe(200);
  });

  async function boqProject(code:string) {
    const dc = await designProject(code);
    const root = dc.root;
    const from = dc.body.to;
    // V2 → V3 changes two different work items. Only the wall change belongs to the DCR.
    const to = await dc.publish(dc.revised.replace("5.,0.2);","6.,0.2);").replace("17.,4.);","18.,4.);"));
    await jobs.drain();
    const versions = await admin.get(root+"/models?all=1");
    const fileId:string = versions.body.find((v:{id:string})=>v.id===to).fileId;
    const walls = {code:"KT-01",name:"Tường ngăn cháy",unit:"volume",price:1_000_000,source:"Báo giá nội bộ"};
    const slab = {code:"KC-01",name:"Sàn bê tông",unit:"volume",price:2_000_000,source:"Bảng giá mẫu"};
    const config = {
      revision:0, rates:[walls,slab], rules:[
        {ifcClass:"IfcWall",type:"",material:"",code:walls.code},
        {ifcClass:"IfcSlab",type:"",material:"",code:slab.code},
      ],
      overrides:[],budget:42_000_000,readers:[dc.id("Semih")],
    };
    const base = root+"/boq";
    const settings=base+"/settings/"+fileId;
    const report=base+"/report?to="+to;
    const compare=report+"&from="+from;
    return {dc,from,to,fileId,walls,slab,config,base,settings,report,compare};
  }

  it("NNI site QA separates roles and links inspections, schedules, evidence and pending payments",async()=>{
    const {dc,to}=await boqProject("NNIQA");
    const url=dc.root+"/site-quality",cost=dc.root+"/estimates",timeline=dc.root+"/timeline/"+to;
    const editorId=dc.id("Semih");
    expect((await semih.get(url)).status).toBe(403);
    expect((await admin.get(url)).body).toMatchObject({revision:0,admin:true,entries:[]});
    expect((await admin.put(url+"/editors",{revision:0,editors:[editorId]})).status).toBe(200);
    expect((await semih.get(url)).body).toMatchObject({editor:true,costAccess:false,revision:1});
    expect((await semih.get(cost)).status).toBe(403);
    expect((await semih.get(url+"/receipts")).status).toBe(403);
    const date="2026-01-01",base={date,title:"Test",note:"Inspection"};
    const task={code:"A",name:"Wall",guids:[WALL1],progress:0,start:date,finish:"2026-01-10",actualStart:null,actualFinish:null};
    expect((await admin.put(timeline,{revision:0,asOf:date,tasks:[task]})).status).toBe(200);
    const save=(revision:number,payload:unknown)=>semih.post(url,{revision,action:"save",payload});
    const submit=(revision:number,id:string)=>semih.post(url,{revision,action:"submit",id});
    const approve=(revision:number,id:string)=>({revision,action:"approve",id,note:"OK"});
    const plan={...base,kind:"itp",code:"ITP01",activity:"Wall",standard:"Drawing",criteria:["Plumb"],point:"hold"};
    const itp=await save(1,plan);
    expect(itp.status,JSON.stringify(itp.body)).toBe(200);
    const planId=itp.body.entries[0].id;
    expect((await submit(2,planId)).status).toBe(200);
    expect((await semih.post(url,approve(3,planId))).status).toBe(403);
    const race=await Promise.all([admin.post(url,approve(3,planId)),admin.post(url,approve(3,planId))]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    const link={versionId:to,guid:WALL1,task:"A",revision:1};
    const ir={...base,kind:"ir",code:"IR01",planId,location:"A",checks:[{label:"Plumb",result:"pass",note:""}],
      evidence:{link,photos:[]}};
    expect((await save(4,{...ir,status:"approved"})).status).toBe(400);
    expect((await save(4,{...ir,evidence:{link:{...link,guid:WALL2},photos:[]}})).status).toBe(400);
    expect((await save(4,{...ir,evidence:{link:{...link,revision:0},photos:[]}})).status).toBe(400);
    const unknown=crypto.randomUUID();
    expect((await save(4,{...ir,evidence:{link,photos:[unknown]}})).status).toBe(400);
    const invalidPhoto={action:"save",revision:4,payload:{...ir,evidence:{link,photos:[unknown]}},attachments:[{id:unknown,dataUrl:"data:image/jpeg;base64,dGVzdA=="}]};
    expect((await semih.post(url,invalidPhoto)).status).toBe(400);
    const saved=await save(4,ir);
    expect(saved.status,JSON.stringify(saved.body)).toBe(200);
    const inspectionId=saved.body.entries.at(-1).id;
    await dc.grant(dc.models,[editorId],"none");
    expect((await semih.get(url)).body.entries.at(-1).evidence.link).toBeNull();
    expect((await semih.post(url,{action:"save",revision:5,id:inspectionId,
      payload:{...ir,evidence:{photos:[],link:null}}})).status).toBe(403);
    await dc.grant(dc.models,dc.approverIds);
    expect((await submit(5,inspectionId)).status).toBe(200);
    expect((await admin.post(url,approve(6,inspectionId))).status).toBe(200);
    const price={id:crypto.randomUUID(),code:"A",name:"Block",unit:"pcs",kind:"material",price:100,freight:0,
      supplier:"",source:"manual",versionId:null,date:"",note:"",sheet:"",row:0};
    const group={id:crypto.randomUUID(),name:"Main",overhead:0,other:0,profit:0,vat:0,temporary:0,reference:null,versionId:null};
    const work={id:crypto.randomUUID(),code:"L",name:"Wall",group:group.id,unit:"m",quantity:100,row:0,
      parts:[{input:price.id,usage:1,factor:1}],extra:{material:0,equipment:0,labor:0,machine:0}};
    expect((await admin.put(cost,{revision:0,editors:[dc.id("Murat")],prices:[price],groups:[group],works:[work]})).status).toBe(200);
    let parentId:string|undefined;
    for(let i=0;i<3;i++){
      const row=await admin.post(cost+"/ledger",{...base,party:"Team",...(parentId?{parentId}:{bookRevision:1})});
      parentId=row.body.id;
      expect((await admin.post(cost+"/ledger/"+parentId+"/finalize",{revision:1})).status).toBe(200);
    }
    const endpoint=cost+"/execution/"+parentId;
    const cert={...base,kind:"certificate",start:date,end:date,code:"C01",quantities:[{id:work.id,quantity:10}]};
    const draft={action:"save",revision:0};
    expect((await admin.post(endpoint,{...draft,payload:{...cert,inspectionIds:[planId]}})).status).toBe(400);
    const result=await admin.post(endpoint,{...draft,payload:{...cert,inspectionIds:[inspectionId]}});
    expect(result.status).toBe(200);
    const certificateId=result.body.entries[0].id;
    const limited=await murat.get(endpoint);
    expect(limited.body.entries[0]).toMatchObject({restrictedInspections:true});
    expect(JSON.stringify(limited.body)).not.toContain(inspectionId);
    expect((await murat.get(cost+"/site-inspections")).body).toEqual([]);
    expect((await murat.post(endpoint,{...draft,id:certificateId,revision:1,payload:cert})).status).toBe(403);
    expect((await admin.get(cost+"/site-inspections")).body[0]).toMatchObject({id:inspectionId,accepted:true});
    expect((await admin.post(endpoint,{action:"approve",revision:1,id:certificateId})).status).toBe(200);
    const payment={action:"save",revision:2,payload:{...base,kind:"payment",certificateId,code:"P",amount:500}};
    const paymentId=(await admin.post(endpoint,payment)).body.entries.at(-1).id;
    const settlement={...base,parentId,party:"Team",executionRevision:3};
    const beforeNcr=await admin.post(cost+"/ledger",settlement);
    expect(beforeNcr.status).toBe(200);
    const finalize=cost+"/ledger/"+beforeNcr.body.id+"/finalize";
    const ncr={...base,kind:"ncr",code:"NCR01",location:"A",inspectionId,assigneeId:editorId,priority:"high",
      due:date,evidence:{link:null,photos:[]}};
    const ncrId=(await save(7,ncr)).body.entries.at(-1).id;
    expect((await submit(8,ncrId)).status).toBe(200);
    expect((await admin.get(cost+"/site-inspections")).body[0]).toMatchObject({id:inspectionId,accepted:false});
    expect((await admin.post(cost+"/ledger",settlement)).body.details).toMatchObject({issue:"siteHold"});
    expect((await admin.post(cost+"/ledger",{...base,parentId,party:"Team"})).body.details).toMatchObject({issue:"siteHold"});
    expect((await admin.post(finalize,{revision:1})).body.details).toMatchObject({issue:"siteHold"});
    const overview=url+"/overview";
    const board=await admin.get(overview);
    expect(board.status).toBe(200);
    expect(board.body.cost.blocked).toEqual([{id:parentId,number:3,count:1}]);
    expect(board.body.quality.open).toBe(1);
    const assigned=await semih.get(overview);
    expect(assigned.body.cost).toBeNull();
    expect(assigned.body.quality.actions[0]).toMatchObject({id:ncrId,kind:"ncr",status:"open"});
    const budgetOnly=await murat.get(overview);
    expect(budgetOnly.body.quality).toBeNull();
    expect(JSON.stringify(budgetOnly.body)).not.toContain(inspectionId);
    expect(budgetOnly.body.cost.blocked).toBeNull();
    const pay={revision:3,action:"approve",id:paymentId};
    expect((await admin.post(endpoint,pay)).body.details).toMatchObject({issue:"siteHold"});
    expect((await semih.post(url,{revision:9,action:"remedy",note:"Corrected",photos:[],id:ncrId})).status).toBe(200);
    expect((await admin.post(endpoint,pay)).status).toBe(400);
    expect((await admin.post(url,{revision:10,action:"close",note:"Checked",id:ncrId})).status).toBe(200);
    expect((await admin.post(finalize,{revision:1})).status).toBe(200);
    expect((await admin.get(overview)).body.cost.blocked).toEqual([]);
    expect((await admin.post(endpoint,pay)).body.paid).toBe(500);
    expect((await admin.post(url,{revision:11,action:"reopen",note:"Check again",id:ncrId})).status).toBe(200);
    expect((await admin.post(endpoint,{...payment,revision:4,payload:{...payment.payload,code:"P2"}})).status).toBe(400);
    expect((await admin.get(endpoint)).body.paid).toBe(500);
    const request={action:"financeSave",revision:4,payload:{...base,kind:"request",code:"R",certificateId,
      owner:"Owner",contractNo:"C",packageName:"Package",invoice:"",attachments:"",recovery:0,retention:100,deduction:0,tax:0,vat:null}};
    expect((await admin.post(endpoint,request)).body.details).toMatchObject({issue:"siteHold"});
    expect((await semih.post(url,{action:"remedy",id:ncrId,revision:12,note:"Fixed",photos:[]})).status).toBe(200);
    expect((await admin.post(url,{action:"close",id:ncrId,revision:13,note:"OK"})).status).toBe(200);
    const requested=await admin.post(endpoint,request);
    expect(requested.status,JSON.stringify(requested.body)).toBe(200);
    const requestId=requested.body.finance.at(-1).id;
    expect((await admin.post(endpoint,{action:"financeApprove",id:requestId,revision:5})).status).toBe(200);
    const release=await admin.post(endpoint,{action:"financeSave",revision:6,payload:{...base,kind:"release",code:"H",requestId,amount:10}});
    expect(release.status).toBe(200);
    expect((await admin.post(url,{action:"reopen",id:ncrId,revision:14,note:"Recheck"})).status).toBe(200);
    expect((await admin.post(endpoint,{action:"financeApprove",id:release.body.finance.at(-1).id,revision:7})).body.details)
      .toMatchObject({issue:"siteHold"});
    expect((await admin.put(url+"/editors",{revision:15,editors:[]})).status).toBe(200);
    expect((await semih.get(overview)).body).toEqual({quality:null,cost:null});
    expect((await semih.get(url)).status).toBe(403);
  });

  it("NNI supply checks estimate and IFC revisions, purchase and stock authority and per-project balances",async()=>{
    const {dc,settings,config,report,to,walls}=await boqProject("NNISUPPLY");
    const path=dc.root+"/estimates",url=path+"/supply";
    expect((await semih.get(url)).status).toBe(403);
    expect((await admin.get(url)).body).toMatchObject({admin:true,entries:[],revision:0,bookRevision:0});
    const price={id:crypto.randomUUID(),code:"A",name:"Block",unit:"pcs",kind:"material",price:100,freight:5,
      supplier:"Vendor",source:"manual",versionId:null,date:"",note:"",sheet:"",row:0};
    const group={id:crypto.randomUUID(),name:"Main",overhead:0,other:0,profit:0,vat:10,temporary:0,reference:null,versionId:null};
    const work={id:crypto.randomUUID(),code:"L",name:"Wall",group:group.id,unit:"m",quantity:100,row:0,
      parts:[{input:price.id,usage:10,factor:1}],extra:{material:0,equipment:0,labor:0,machine:0}};
    const book={revision:0,editors:[dc.id("Semih")],prices:[price],groups:[group],works:[work]};
    expect((await admin.put(path,book)).status).toBe(200);
    expect((await admin.put(settings,config)).status).toBe(200);
    const line=(await semih.get(report)).body.after.lines.find((l:{code:string})=>l.code===walls.code);
    const date="2026-04-01",common={date,note:"Checked"};
    const source={versionId:to,revision:1,code:line.code,quantity:line.quantity,usage:10};
    const request={...common,kind:"request",code:"PR",inputId:price.id,quantity:Number((source.quantity*10).toFixed(6)),source,needBy:date};
    const save=(revision:number,payload:unknown)=>semih.post(url,{action:"save",revision,bookRevision:1,payload});
    const approve=(revision:number,id:string)=>({action:"approve",revision,bookRevision:1,id});
    expect((await save(0,{...request,snapshot:{}})).status).toBe(400);
    expect((await save(0,{...request,source:{...source,revision:0}})).status).toBe(400);
    expect((await save(0,{...request,quantity:50,source:{...source,quantity:5}})).status).toBe(400);
    const draft=await save(0,request);
    expect(draft.status,JSON.stringify(draft.body.details)).toBe(200);
    const requestId=draft.body.entries[0].id;
    expect((await semih.post(url,approve(1,requestId))).status).toBe(403);
    const race=await Promise.all([admin.post(url,approve(1,requestId)),admin.post(url,approve(1,requestId))]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    const po={...common,kind:"order",code:"PO",requestId,quantity:10,price:100,freight:5,
      offerId:price.id,supplier:price.supplier,delivery:date,terms:""};
    expect((await save(2,{...po,price:1})).status).toBe(400);
    const orderId=(await save(2,po)).body.entries.at(-1).id;
    const order=await admin.post(url,approve(3,orderId));
    expect(order.body.entries.at(-1).snapshot).toMatchObject({value:1050,offer:{id:price.id}});
    const receipt={...common,kind:"receipt",code:"IN",orderId,warehouse:"A",quantity:7};
    const received=(await save(4,receipt)).body.entries.at(-1);
    expect((await admin.post(url,approve(5,received.id))).status).toBe(200);
    const linked={...receipt,code:"OUT",kind:"issue",zone:"East",quantity:4,link:{versionId:to,guid:WALL1},
      storey:(await admin.get(dc.root+"/timeline/"+to)).body.elements.find((x:{guid:string})=>x.guid===WALL1).storey||"L1"};
    expect((await save(6,{...linked,quantity:8})).status).toBe(400);
    expect((await save(6,{...linked,link:{versionId:to,guid:"1"+"Z".repeat(21)}})).status).toBe(400);
    const issue=await save(6,linked);
    expect(issue.status,JSON.stringify(issue.body.details)).toBe(200);
    expect((await admin.post(url,approve(7,issue.body.entries.at(-1).id))).status).toBe(200);
    const other=(await boqProject("NNISUPPLY2")).dc.root+"/estimates/supply";
    expect((await admin.get(other)).body.entries).toEqual([]);
    expect((await admin.post(other,{action:"save",revision:0,bookRevision:0,payload:receipt})).status).toBe(400);
    const payment={...common,kind:"payment",code:"PAY",orderId,amount:1051};
    expect((await save(8,payment)).status).toBe(400);
    expect((await admin.put(settings,{...config,revision:1,readers:[]})).status).toBe(200);
    expect((await semih.get(url)).body.entries[0].source).toBeNull();
    expect((await admin.get(url)).body.entries[0].source).toMatchObject({versionId:to,revision:1});
    expect((await admin.put(path,{...book,revision:1,works:[],prices:[{...price,unit:"m"}]})).status).toBe(400);
    expect((await admin.put(path,{...book,revision:1})).status).toBe(200);
    expect((await save(8,{...payment,amount:1050})).status).toBe(409);
    expect((await admin.put(path,{...book,revision:2,editors:[]})).status).toBe(200);
    expect((await semih.get(url)).status).toBe(403);
    expect((await semih.post(url,approve(8,orderId))).status).toBe(403);
  });

  it("NNI construction requires a finalized contract, serializes certificates and guards contractor payments",async()=>{
    const {dc}=await boqProject("NNIFIELD");
    const path=dc.root+"/estimates",ledger=path+"/ledger";
    const price={id:crypto.randomUUID(),kind:"labor",code:"P",name:"Rate",unit:"h",price:100,
      freight:0,source:"norm",supplier:"",date:"",sheet:"",row:0,note:"",versionId:null};
    const group={id:crypto.randomUUID(),name:"Main",overhead:0,other:0,profit:0,vat:10,temporary:0,reference:null,versionId:null};
    const line={id:crypto.randomUUID(),code:"L",name:"Work",group:group.id,unit:"m",quantity:10,row:0,
      parts:[{input:price.id,usage:1,factor:1}],extra:{material:0,equipment:0,labor:0,machine:0}};
    const book={revision:0,editors:[dc.id("Semih")],prices:[price],groups:[group],works:[line]};
    expect((await admin.put(path,book)).status).toBe(200);
    const info={title:"Test",note:"Internal",date:"2026-01-01"},meta={...info,party:"Team"};
    let row=(await admin.post(ledger,{...meta,bookRevision:1})).body;
    const endpoint=(id:string)=>path+"/execution/"+id;
    for(const stage of ["estimate","tender","contract"]){
      expect((await admin.get(endpoint(row.id))).status).toBe(400);
      expect((await admin.post(ledger+"/"+row.id+"/finalize",{revision:1})).status).toBe(200);
      if(stage==="contract")break;
      expect((await admin.get(endpoint(row.id))).status).toBe(400);
      row=(await admin.post(ledger,{...meta,parentId:row.id})).body;
    }
    const url=endpoint(row.id);
    expect((await admin.get(url)).body).toMatchObject({revision:0,admin:true,budget:null,revised:1100,certified:0,paid:0});
    expect((await semih.get(url)).body.admin).toBe(false);
    const other=(await boqProject("NNIFIELD2")).dc.root+"/estimates/execution/"+row.id;
    expect((await admin.get(other)).status).toBe(404);
    const budget={revision:0,action:"budget",amount:1200,note:"Approved"};
    expect((await admin.post(other,budget)).status).toBe(404);
    expect((await semih.post(url,budget)).status).toBe(403);
    expect((await admin.post(url,budget)).body.budget).toBe(1200);
    expect((await admin.post(url,budget)).status).toBe(409);
    const variation={...info,kind:"variation",code:"V",changes:[{id:line.id,quantity:2}],additions:[]};
    const save={revision:1,action:"save",payload:variation};
    expect((await semih.post(url,{...save,payload:{...variation,value:1}})).status).toBe(400);
    const draft=(await semih.post(url,save)).body;
    expect(draft.revised).toBe(1100);
    const approve={revision:2,action:"approve",id:draft.entries[0].id};
    expect((await semih.post(url,approve)).status).toBe(403);
    expect((await admin.post(url,approve)).body.revised).toBe(1320);
    const cert={...info,kind:"certificate",start:info.date,end:info.date,code:"Q1",quantities:[{id:line.id,quantity:8}]};
    const saved=(await semih.post(url,{...save,revision:3,payload:cert})).body;
    const certificateId=saved.entries[1].id;
    const accepted=(await admin.post(url,{...approve,revision:4,id:certificateId})).body;
    expect(accepted.certified).toBe(880);
    const payment={...info,kind:"payment",certificateId,code:"P1",amount:881};
    expect((await admin.post(url,{...save,revision:5,payload:payment})).body.details).toEqual({issue:"overpay"});
    const pending=(await semih.post(url,{...save,revision:5,payload:{...payment,amount:800}})).body;
    const submit=()=>admin.post(url,{...approve,revision:6,id:pending.entries[2].id});
    const race=await Promise.all([submit(),submit()]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    expect((await admin.get(url)).body).toMatchObject({revision:7,paid:800});
    const snapshot={...meta,parentId:row.id,executionRevision:6};
    expect((await admin.post(ledger,snapshot)).status).toBe(409);
    const settlement=(await semih.post(ledger,{...snapshot,executionRevision:7})).body;
    expect(settlement).toMatchObject({stage:"settlement",total:880,content:{lines:[{id:line.id,quantity:8}]}});
    expect((await admin.get(ledger+"/"+row.id)).body.total).toBe(1100);
    const portfolio=path+"/portfolio";
    const initial=await semih.get(portfolio);
    expect(initial.body).toMatchObject([{id:row.id,party:"Team",revision:7,cashPaid:800,due:80}]);
    expect(initial.body[0]).not.toHaveProperty("content");
    expect((await admin.get(other.split("/execution/")[0]+"/portfolio")).body).toEqual([]);
    const advance={...info,code:"A",kind:"advance",amount:100};
    const finance={revision:7,action:"financeSave",payload:advance};
    expect((await semih.post(url,{...finance,payload:{...advance,snapshot:{}}})).status).toBe(400);
    const a=(await semih.post(url,finance)).body.finance[0];
    const confirm={action:"financeApprove",id:a.id,revision:8};
    expect((await semih.post(url,confirm)).status).toBe(403);
    expect((await admin.post(url,confirm)).status).toBe(200);
    expect((await admin.post(url,confirm)).status).toBe(409);
    const request={...info,code:"R",kind:"request",certificateId,owner:"O",contractNo:"C",packageName:"P",
      invoice:"",attachments:"",vat:80,variationValue:0,recovery:20,retention:10,deduction:5,tax:5};
    const req=(await semih.post(url,{...finance,revision:9,payload:request})).body.finance[1];
    const result=await admin.post(url,{...confirm,id:req.id,revision:10});
    expect(result.body.finance[1]).toMatchObject({value:40,snapshot:{previousPaid:800,revision:11,outstandingAdvance:80}});
    const more={...save,revision:11,payload:{...payment,code:"P2",amount:41}};
    expect((await admin.post(url,more)).body.details).toEqual({issue:"overpay"});
    const release={...info,kind:"release",requestId:req.id,amount:11,code:"H"};
    expect((await admin.post(url,{...finance,revision:11,payload:release})).body.details).toEqual({issue:"retentionLimit"});
    const paid=(await admin.post(url,{...more,payload:{...more.payload,amount:40}})).body;
    expect((await admin.post(url,{...approve,revision:12,id:paid.entries[3].id})).status).toBe(200);
    const end=await semih.get(portfolio);
    expect(end.body).toMatchObject([{id:row.id,original:1100,revised:1320,paid:840,cashPaid:940,due:0,
      retained:10,deductions:5,tax:5,budget:1200,outstandingAdvance:80}]);
    expect((await semih.get(url)).body.finance[1].snapshot.previousPaid).toBe(800);
    expect((await admin.put(path,{...book,revision:1,editors:[]})).status).toBe(200);
    expect((await semih.get(url)).status).toBe(403);
    expect((await semih.get(portfolio)).status).toBe(403);
    expect((await semih.post(url,{...save,revision:7})).status).toBe(403);
  });

  it("NNI cost control validates prices and norms, isolates history and freezes successive stages",async()=>{
    const {dc}=await boqProject("NNICOST");
    const path=dc.root+"/estimates",ledger=path+"/ledger",history=path+"/price-history";
    const meta={title:"Package",party:"Supplier",date:"2026-01-31",note:""};
    expect((await semih.get(history)).status).toBe(403);
    expect((await semih.get(ledger)).status).toBe(403);
    const machine={cost:100000,shifts:100,salvageThreshold:200000,salvage:10,depreciation:20,repair:4,other:1,
      fuel:"",fuelUnit:"",usage:0,fuelPrice:0,factor:1,operators:1,wage:300};
    const price={id:crypto.randomUUID(),kind:"machine",code:"CA",name:"Test",unit:"ca",price:550,machine,
      freight:0,source:"norm",supplier:"",date:"",sheet:"",row:0,note:"",versionId:null};
    const group={id:crypto.randomUUID(),name:"Main",overhead:0,other:0,profit:0,vat:10,temporary:0,reference:null,versionId:null};
    const norm={id:crypto.randomUUID(),name:"Line",code:"N",unit:"m",parts:[{input:price.id,usage:1,factor:1}],
      extra:{material:0,equipment:0,labor:0,machine:0}};
    const recipe={...norm,discipline:"mep",reference:"test",ifcClasses:["IfcDuctSegment"]};
    const book={revision:0,editors:[dc.id("Semih")],prices:[price],groups:[group],norms:[recipe],
      works:[{...norm,group:group.id,row:0,quantity:2}]};
    expect((await admin.put(path,{...book,prices:[{...price,price:1}]})).status).toBe(400);
    expect((await admin.put(path,{...book,norms:[recipe,recipe]})).status).toBe(400);
    expect((await admin.put(path,{...book,norms:[{...recipe,ifcClasses:["Wall","IfcWall"]}]})).status).toBe(400);
    expect((await admin.put(path,{...book,prices:[],works:[]})).status).toBe(400);
    expect((await admin.put(path,book)).status).toBe(200);
    expect((await semih.get(path)).body.norms).toEqual([recipe]);
    expect((await semih.post(ledger,{...meta,bookRevision:0})).status).toBe(409);
    const first=(await semih.post(ledger,{...meta,bookRevision:1})).body;
    expect(first).toMatchObject({revision:1,stage:"estimate",number:1,total:1210,finalizedAt:null});
    const {norms:_,...legacy}=book;
    const changedKind={...price,kind:"labor",machine:undefined};
    expect((await admin.put(path,{...legacy,revision:1,works:[],prices:[changedKind]})).status).toBe(400);
    expect((await admin.put(path,{...legacy,revision:1,prices:[{...price,machine:undefined,unit:"hour"}]})).status).toBe(400);
    expect((await admin.put(path,{...legacy,revision:1})).status).toBe(200);
    expect((await admin.get(path)).body.norms).toHaveLength(1);
    const changed={...price,machine:{...machine,wage:400},price:650};
    expect((await admin.put(path,{...book,revision:2,prices:[changed]})).status).toBe(200);
    expect((await admin.put(path,{...book,revision:3,prices:[],works:[],norms:[]})).status).toBe(200);
    expect((await semih.get(history)).body).toMatchObject({revision:4,events:[
      {revision:1,price,event:"added"},{revision:3,price:changed,event:"updated"},{revision:4,price:changed,event:"removed"}]});
    const page=(await semih.get(history+"?limit=1")).body;
    expect(page.events).toHaveLength(1);
    expect(page.next).toEqual({after:1,priceId:price.id});
    expect((await semih.get(history+"?after=1&priceId="+price.id)).body.events.map((e:{revision:number})=>e.revision)).toEqual([3,4]);
    expect((await semih.get(history+"?after=1")).status).toBe(400);
    expect((await semih.get(ledger+"/"+first.id)).body.total).toBe(1210);
    const patch={...meta,revision:1,lines:[{id:norm.id,quantity:3,rate:600}],adjustment:-10,note:"Discount"};
    expect((await semih.put(ledger+"/"+first.id,patch)).status).toBe(400);
    expect((await semih.post(ledger,{...meta,parentId:first.id})).status).toBe(400);
    expect((await semih.post(ledger+"/"+first.id+"/finalize",{revision:1})).status).toBe(403);
    const other=(await boqProject("NNICOSTB")).dc.root+"/estimates/ledger";
    expect((await admin.get(other+"/"+first.id)).status).toBe(404);
    let current=first;
    for(const stage of ["tender","contract","settlement","end"]){
      const item=ledger+"/"+current.id;
      expect((await admin.post(item+"/finalize",{revision:current.revision})).body.finalizedAt).toBeTruthy();
      expect((await admin.put(item,{...patch,revision:current.revision+1})).status).toBe(409);
      const input={...meta,parentId:current.id};
      expect((await admin.post(other,input)).status).toBe(404);
      const next=await semih.post(ledger,input);
      if(stage==="end"){expect(next.status).toBe(400);break;}
      expect(next.body).toMatchObject({stage,total:current.total,parentId:current.id});
      current=next.body;
      if(stage==="tender"){
        const id=ledger+"/"+current.id;
        expect((await semih.put(id,{...patch,lines:[]})).status).toBe(400);
        expect((await semih.put(id,{...patch,note:""})).status).toBe(400);
        current=(await semih.put(id,patch)).body;
        expect(current).toMatchObject({revision:2,total:1970});
        expect((await admin.put(id,patch)).status).toBe(409);
      }
    }
    const list=(await admin.get(ledger)).body;
    expect(list).toHaveLength(4);
    expect(list[0]).not.toHaveProperty("content");
    expect((await admin.put(path,{...book,revision:4,editors:[]})).status).toBe(200);
    expect((await semih.get(ledger+"/"+first.id)).status).toBe(403);
    expect((await semih.get(history)).status).toBe(403);
  });

  it("NNI estimates work without pricing an IFC, isolate suppliers and prevent stale edits", async()=>{
    const {dc,to}=await boqProject("NNIINPUT");
    const path=dc.root+"/estimates";
    const editor=dc.id("Semih");
    const blank={prices:[],groups:[],works:[],editors:[editor],revision:0};
    expect((await semih.get(path)).status).toBe(403);
    expect((await admin.get(path)).body).toMatchObject({admin:true,revision:0,prices:[]});
    expect((await admin.put(path,blank)).body).toMatchObject({revision:1});
    expect((await admin.put(path,blank)).status).toBe(409);
    expect((await semih.get(path)).body).toMatchObject({admin:false,revision:1,editors:[],members:[]});
    const price={id:crypto.randomUUID(),kind:"machine",code:"CA",name:"Test",unit:"ca",price:1500.25,
      freight:0,source:"norm",supplier:"",date:"",sheet:"",row:0,note:"",versionId:null};
    const input={...blank,revision:1,editors:[],prices:[price]};
    expect((await semih.put(path,{...input,editors:[editor]})).status).toBe(403);
    expect((await semih.put(path,{...input,prices:[price,price]})).status).toBe(400);
    expect((await semih.put(path,{...input,prices:[{...price,versionId:to}]})).status).not.toBe(200);
    expect((await semih.put(path,input)).body).toMatchObject({revision:2});
    expect((await admin.get(path)).body).toMatchObject({editors:[editor],prices:[price]});
    expect((await admin.put(path,{...input,revision:2})).status).toBe(200);
    expect((await semih.get(path)).status).toBe(403);
  });

  it("binds approved BEP clauses to Revit, upload, IFC review and 4D/5D writes in the same project",async()=>{
    const {root,models,id,body:{to}} = await designProject("BEP01");
    const pid = root.split("/").at(-1)!;
    expect((await admin.put(root+"/folders/"+models+"/permissions", {mode:"replace",
      entries:[{subjectType:"user",subjectId:id("Semih"),level:"edit"}]})).status).toBe(200);
    const draft=await semih.post(root+"/bep",{
      id:null,revision:0,kind:"BEP",title:"BEP",sections:[{id:"qa",title:"Validation",body:"Controls"}],
      rules:[
        {sectionId:"qa",stage:"upload",key:"allowedExtensions",value:"ifc,pdf"},
        {sectionId:"qa",stage:"review",key:"ifcScore",value:"100"},
        {sectionId:"qa",stage:"timeline",key:"linkedTasks",value:""},
        {sectionId:"qa",stage:"cost",key:"pricedLines",value:""},
      ],
    });
    expect(draft.status,JSON.stringify(draft.body)).toBe(200);
    const action=root+"/bep/"+draft.body.id;
    expect((await semih.post(action+"/submit",{revision:1,comment:""})).status).toBe(200);
    const upload=(name:string)=>admin.upload(root+"/folders/"+models+"/files",[{name,data:"model"}]);
    expect((await upload("a.rvt")).status).toBe(200);
    expect((await admin.post(action+"/approve",{revision:2,comment:""})).status).toBe(200);
    const bim={kind:"BEP",version:1,projectId:pid,sectionId:"qa"};
    const blocked=await upload("a.rvt");
    expect(blocked.status).toBe(400);
    expect(blocked.body.results[0]).toMatchObject({ok:false,details:{bim}});
    expect((await upload("b.pdf")).status).toBe(200);
    const config=(await admin.get(root+"/model-quality")).body;
    expect(config).toMatchObject({rules:{minimum:0},effectiveMinimum:100});
    expect((await admin.put(root+"/model-quality",{revision:config.revision,rules:{...config.rules,
      requirements:["IFCWALL:Pset_WallCommon.FireRating"]}})).body.effectiveMinimum).toBe(100);
    const pre=await admin.post(root+"/naming/validate",{folderId:models,names:["two.rvt","valid.ifc"],
      codes:{suitabilityCode:"S0",revisionCode:"P01.01"}});
    expect(pre.body.preflight.quality.minimum).toBe(100);
    expect(pre.body.results.map((r:{ok:boolean})=>r.ok)).toEqual([false,true]);
    const template=await admin.post(root+"/workflow-templates",{name:"QA",
      steps:[{name:"Check",assignees:[{type:"role",id:"project_admin"}],rule:"any",days:1,outcomes:["approved"]}]});
    const preview=await admin.post(root+"/reviews/preview",{templateId:template.body.id,name:"QA",versionIds:[to]});
    expect(preview.body.problems.join(" ")).toContain("BEP v1");
    const task={code:"1",name:"Walls",start:"2027-01-01",finish:"2027-01-02",actualStart:null,actualFinish:null,progress:0};
    const save=(guids:string[])=>admin.put(root+"/timeline/"+to,{revision:0,asOf:"2027-01-01",tasks:[{...task,guids}]});
    expect((await save([])).body).toMatchObject({error:"bim_policy",details:{bim}});
    expect((await save([WALL1])).body).toMatchObject({revision:1});
    const group=crypto.randomUUID();
    const [estimate]=await handle.db.insert(costRecords).values({
      projectId:pid,number:1,bookRevision:1,revision:1,stage:"estimate",title:"Pricing",total:0,updatedBy:"Admin",
      content:{lines:[{id:crypto.randomUUID(),group,code:"A",name:"Walls",unit:"m",quantity:1,rate:0}],
        scopes:[{id:group,name:"Walls",overhead:0,other:0,profit:0,vat:0,temporary:0}],adjustment:0,note:"",party:"",date:"2027-01-01"},
    }).returning();
    const ledger=root+"/estimates/ledger/"+estimate!.id;
    expect((await admin.post(ledger+"/finalize",{revision:1})).body).toMatchObject({error:"bim_policy",details:{bim}});
    expect((await admin.get(ledger)).body.finalizedAt).toBeNull();
  });

  it("NNI timeline pins tasks to IFC versions, validates dates and rejects duplicate allocation",async()=>{
    const {dc,to,from}=await boqProject("NNI4D");
    const path=dc.root+"/timeline/"+to;
    const t={code:"A",name:"Wall",progress:25,start:"2027-01-01",finish:"2027-01-31",
      actualStart:"2027-01-03",actualFinish:null,guids:[WALL1]};
    const input={revision:0,asOf:"2027-01-15",tasks:[t]};
    expect((await admin.get(path)).body).toMatchObject({admin:true,revision:0,tasks:[]});
    expect((await semih.put(path,input)).status).toBe(403);
    for(const tasks of [[{...t,start:"2026-02-30"}],[{...t,finish:"2026-12-30"}],[{...t,guids:[DUCT]}],
      [t,{...t,code:"B"}],[{...t,actualFinish:"2027-01-14"}],[{...t,progress:101}]]){
      expect((await admin.put(path,{...input,tasks})).status).toBe(400);
    }
    expect((await admin.put(path,input)).body).toMatchObject({revision:1});
    expect((await admin.put(path,input)).status).toBe(409);
    expect((await semih.get(path)).body).toMatchObject({...input,admin:false,revision:1});
    expect((await admin.get(dc.root+"/timeline/"+from)).body).toMatchObject({revision:0,tasks:[]});
  });

  it("BIM 5D validates the price book and calculates single-version costs and same-file changes", async () => {
    const {dc,from,to,walls,slab,config,settings,report,compare}=await boqProject("BIM51");
    const initial=await admin.get(settings);
    expect(initial.status,JSON.stringify(initial.body)).toBe(200);
    expect(initial.body).toMatchObject({admin:true,revision:0,rates:[],budget:null});
    expect((await semih.get(settings)).status).toBe(403);
    expect((await semih.put(settings,config)).status).toBe(403);
    for (const invalid of [
      {rates:[walls,{...slab,code:"kt-01"}]}, {rates:[{...walls,price:-1},slab]},
      {rates:[{...walls,price:2.75},slab]}, {rates:[{...walls,price:1e12+1},slab]},
      {rules:[{...config.rules[0],code:"UNKNOWN"}]}, {overrides:[{guid:WALL1,code:"UNKNOWN"}]},
      {readers:[crypto.randomUUID()]}, {budget:-1},
    ]) {
      const response=await admin.put(settings,{...config,...invalid});
      expect(response.status,JSON.stringify(invalid)).toBe(400);
    }
    // Only one submission may win a concurrent edit of the same revision.
    const race=await Promise.all([admin.put(settings,config),admin.put(settings,config)]);
    expect(race.map(r=>r.status).sort()).toEqual([200,409]);
    const reader=await semih.get(settings);
    expect(reader.body).toMatchObject({admin:false,revision:1,readers:[],members:[],budget:42_000_000});
    expect((await murat.get(compare)).status).toBe(403); // can view the model but not the rates
    const single=await semih.get(report);
    expect(single.status,JSON.stringify(single.body)).toBe(200);
    expect(single.body).toMatchObject({revision:1,from:null,to:{id:to},before:null,delta:null,
      after:{incomplete:false,total:42_600_000,pricedCount:3}});
    expect(single.body.after.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({code:walls.code,count:2,quantity:6.6,amount:6_600_000}),
      expect.objectContaining({code:slab.code,count:1,quantity:18,amount:36_000_000}),
    ]));
    let pair=await admin.get(compare);
    // Reading an older model version can enqueue a separate measurement index job.
    if(pair.status===409&&pair.body.error==="preparing"){
      await jobs.drain();
      pair=await admin.get(compare);
    }
    expect(pair.status,JSON.stringify(pair.body)).toBe(200);
    expect(pair.body).toMatchObject({from:{id:from},to:{id:to},before:{total:40_000_000},
      after:{total:42_600_000},delta:2_600_000,change:null,budget:42_000_000});
    expect((await admin.get(report+"&from="+to)).status).toBe(400);
    expect((await admin.get(dc.root+"/boq/report?to="+from+"&from="+to)).status).toBe(400);
    const other=await dc.publish(dc.revised,"Other.ifc");
    await jobs.drain();
    expect((await admin.get(report+"&from="+other)).status).toBe(400);

    const manual={...walls,code:"MAN",unit:"count",price:100_000};
    const updated=await admin.put(settings,{...config,revision:1,rates:[walls,slab,manual],
      overrides:[{guid:WALL1,code:manual.code}]});
    expect(updated.body.revision).toBe(2);
    const mapped=(await semih.get(compare)).body;
    expect(mapped.after.elements).toContainEqual(expect.objectContaining({guid:WALL1,manual:true,code:"MAN",quantity:1}));
    expect(mapped).toMatchObject({after:{total:39_100_000},delta:2_000_000});
    // This second file shares GlobalIds. Its budget and manual mapping must remain independent.
    const second=(await admin.get(dc.root+"/boq/report?to="+other)).body;
    expect(second).toMatchObject({budget:null,after:{total:40_000_000}});
    expect(second.after.elements).toContainEqual(expect.objectContaining({guid:WALL1,manual:false,code:walls.code}));
    const otherSettings=dc.root+"/boq/settings/"+second.to.fileId;
    expect((await admin.put(otherSettings,{...config,revision:2})).status).toBe(400); // would orphan MAN
    await dc.grant(dc.models,[dc.id("Semih")],"none");
    expect([403,404]).toContain((await semih.get(settings)).status);
    expect([403,404]).toContain((await semih.get(report)).status);
  });

  it("BIM 5D revokes price access when a member leaves and is added again", async () => {
    const {dc,config,settings,report}=await boqProject("BIM54");
    const book={...config,readers:dc.approverIds};
    expect((await admin.put(settings,book)).body.revision).toBe(1);
    expect((await semih.get(report)).status).toBe(200);
    expect((await admin.del(dc.root+"/members/"+dc.id("Osman"))).status).toBe(200);
    expect((await admin.get(settings)).body.revision).toBe(1); // removing a non-reader leaves the book unchanged

    expect((await admin.del(dc.root+"/members/"+dc.id("Semih"))).status).toBe(200);
    expect((await semih.get(report)).status).toBe(404);
    expect((await admin.post(dc.root+"/members",{email:"semih@7d.test"})).status).toBe(200);
    await dc.grant(dc.models,dc.approverIds);
    expect((await semih.get(report)).status).toBe(403);
    expect((await semih.get(settings)).status).toBe(403);
    expect((await murat.get(report)).status).toBe(200);
    expect((await admin.get(settings)).body).toMatchObject({revision:2,readers:[dc.id("Murat")]});
    expect((await admin.put(settings,{...book,revision:1})).status).toBe(409);
    expect((await admin.put(settings,{...book,revision:2})).body.revision).toBe(3);
    expect((await semih.get(report)).status).toBe(200);
  });

  it("BIM 5D fixes a cost snapshot to DCR targets and respects the drawing and price permissions", async () => {
    const {dc,base,from,to,walls,slab,config,settings,compare}=await boqProject("BIM52");
    expect((await admin.put(dc.base+"/policy",{revision:0,approverIds:dc.approverIds})).status).toBe(200);
    const proposal={...dc.body,from,to,guids:[WALL1]};
    const created=await admin.post(dc.base,proposal);
    expect(created.status,JSON.stringify(created.body)).toBe(200);
    const id:string=created.body.id;
    const scope=compare+"&changeId="+id;
    const link=base+"/changes/"+id+"/link";
    const links=link+"s";
    expect((await admin.put(settings,{...config,rates:[{...walls,price:null},slab]})).body.revision).toBe(1);
    const incomplete=(await admin.get(scope)).body;
    expect(incomplete).toMatchObject({after:{total:null,elements:[{guid:WALL1,issue:"unpriced"}]},delta:null});
    expect((await admin.post(link,{revision:1})).status).toBe(409);
    expect((await admin.get(links)).body).toEqual([]);
    expect((await admin.put(settings,{...config,revision:1})).body.revision).toBe(2);
    expect((await admin.get(base+"/report?to="+to+"&from="+dc.body.from+"&changeId="+id)).status).toBe(400);
    const scoped=(await admin.get(scope)).body;
    expect(scoped).toMatchObject({change:{id,canLink:true,costVnd:proposal.costVnd},budget:null,
      before:{total:3_000_000},after:{total:3_600_000},delta:600_000});
    expect(scoped.after.elements.map((e:{guid:string})=>e.guid)).toEqual([WALL1]);
    expect((await semih.get(scope)).body.change.canLink).toBe(false);
    expect((await semih.post(link,{revision:2})).status).toBe(403);
    expect((await admin.post(link,{revision:1})).status).toBe(409);
    const saved=await admin.post(link,{revision:2});
    expect(saved.status,JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({changeId:id,revision:2,before:3_000_000,after:3_600_000,delta:600_000});
    expect(saved.body.lines).toHaveLength(1);
    expect(saved.body.lines[0]).toMatchObject({code:walls.code,price:walls.price,source:walls.source,
      beforeQuantity:3,afterQuantity:3.6,before:3_000_000,after:3_600_000,delta:600_000});
    expect((await admin.post(link,{revision:2})).status).toBe(409);
    expect((await murat.get(links)).status).toBe(403); // DCR owner alone cannot read BOQ
    expect((await admin.put(settings,{...config,revision:2,rates:[{...walls,price:1_500_000},slab]})).body.revision).toBe(3);
    expect((await admin.post(link,{revision:3})).body.delta).toBe(900_000);
    expect((await semih.get(links)).body).toMatchObject([{revision:3,delta:900_000},saved.body]);
    const unchanged=(await admin.get(dc.base+"/"+id)).body;
    expect(unchanged.costVnd).toBe(proposal.costVnd);
    expect(unchanged.status).toBe("review");
    await dc.grant(dc.drawings,[dc.id("Semih")],"none");
    expect((await semih.get(compare)).status).toBe(200);
    expect((await semih.get(scope)).status).toBe(404);
    expect((await semih.get(links)).status).toBe(404);
    expect((await admin.post(dc.base+"/"+id+"/action",{revision:unchanged.revision,action:"withdraw",note:"Rút đề nghị"})).status).toBe(200);
    expect((await admin.put(settings,{...config,revision:3})).body.revision).toBe(4);
    expect((await admin.post(link,{revision:4})).status).toBe(409);
    expect((await admin.get(links)).body).toHaveLength(2);
  });

  it("BIM 5D previews anonymous quantities and invalidates CLI confirmation when price revision changes", async () => {
    const {dc,base,from,to,fileId,config,settings,walls,slab}=await boqProject("BIM53");
    expect((await admin.put(settings,config)).body.revision).toBe(1);
    const review=base+"/review/"+to+"/"+from+"/all/analyze";
    const send=vi.spyOn(cli,"cliAnswer").mockResolvedValue("Kiểm tra khối lượng [1]");
    vi.stubEnv("HOST","127.0.0.1");
    vi.stubEnv("NNI_CLI_EMAIL","admin@7d.test");
    try {
      expect((await murat.post(review,{provider:"codex"})).status).toBe(403);
      expect((await semih.post(review,{provider:"codex"})).body.state).toBe("blocked");
      const first=(await admin.post(review,{provider:"codex"})).body;
      expect(first.state).toBe("preview");
      const privateData=[to,from,fileId,WALL1,dc.newWall,SLAB,"DA01-TK","Duvar-01","Zemin Kat",
        ...config.rates.flatMap(r=>[r.code,r.name,r.source,String(r.price)]),String(config.budget),"42600000"];
      for (const token of privateData) expect(JSON.stringify(first.preview)).not.toContain(token);
      const reuse={provider:"codex",confirmation:first.confirmation};
      expect((await admin.post(review,{...reuse,provider:"claude"})).body.state).toBe("preview");
      expect((await admin.post(review.replace(from,"single"),reuse)).body.state).toBe("preview");
      expect((await admin.put(settings,{...config,revision:1,rates:[{...walls,price:1_500_000},slab]})).body.revision).toBe(2);
      const fresh=(await admin.post(review,reuse)).body;
      expect(fresh.state).toBe("preview");
      expect(send).not.toHaveBeenCalled();
      expect((await admin.post(review,{provider:"codex",confirmation:fresh.confirmation})).body.state).toBe("answered");
      expect(send).toHaveBeenCalledTimes(1);
      for (const token of [...privateData,"1500000"]) expect(JSON.stringify(send.mock.calls[0])).not.toContain(token);
    } finally {send.mockRestore();vi.unstubAllEnvs();}
  });

  it("routes open IFC pairs once, follows discipline ownership and verifies current geometry", async () => {
    const root = `/projects/${projectId}`;
    const path = root+"/ifc-scans";
    const mep = await upload("routing.ifc", fixture("coord-mep-v2.ifc"));
    const arch = await upload("routing-arch.ifc", fixture("coord-arch.ifc"));
    await jobs.drain();
    const user = (await admin.get(root+"/members")).body.find((m:any)=>m.name==="Semih");
    const input = {type:"clearance",toleranceMm:10,matrix:{"A/MEP":50},models:[
      {versionId:arch.versionId,discipline:"A"},{versionId:mep.versionId,discipline:"MEP"}]};
    const scan=(await admin.post(path,input)).body;
    await jobs.drain();
    const url=path+"/"+scan.id;
    const report=(await admin.get(url)).body;
    expect(report.count).toBe(2);
    const route={discipline:"MEP",assigneeUserId:user.userId,priority:"high",days:4};
    const routing={key:"A/MEP",route};
    const assign={key:routing.key,route,indices:[0,1]};
    expect((await semih.post(url+"/assign",assign)).status).toBe(403);
    expect((await admin.put(url+"/routing",routing)).status).toBe(409);
    expect((await admin.patch(url+"/watch",{enabled:true})).status).toBe(200);
    expect((await semih.put(url+"/routing",routing)).status).toBe(403);
    expect((await admin.put(url+"/routing",{...routing,route:{...route,discipline:"S"}})).status).toBe(400);
    expect((await admin.put(url+"/routing",routing)).status).toBe(200);
    expect((await admin.get(url)).body.routing["A/MEP"]).toEqual(route);
    expect((await admin.post(url+"/pairs/0/decision",{status:"excluded",reason:"opening",revision:0})).status).toBe(200);
    expect((await admin.post(url+"/assign",{...assign,indices:[3]})).status).toBe(400);
    const submit=()=>admin.post(url+"/assign",assign);
    const results=await Promise.all([submit(),submit()]);
    expect(results.map(r=>r.body.created).sort()).toEqual([0,1]);
    const list=async ()=>(await admin.get(root+"/issues")).body.filter((i:any)=>i.labels?.includes("NNI-IFC") &&
      i.viewpoint?.fileVersionIds.includes(arch.versionId));
    const initial=await list();
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({assigneeUserId:user.userId,priority:"high"});
    expect(initial[0].dueDate).toBeTruthy();
    expect(initial[0].viewpoint.selection.sort()).toEqual([report.pairs[1].a.globalId,report.pairs[1].b.globalId].sort());
    const next=await upload("routing.ifc",fixture("coord-mep.ifc"));
    await jobs.drain();
    const all=await list();
    expect(all).toHaveLength(2);
    const latest=all.find((i:any)=>i.viewpoint.fileVersionIds.includes(next.versionId));
    expect(latest.viewpoint.selection.sort()).toEqual([DUCT,WALL1].sort());
    expect(latest.labels).toContain("NNI-MEP");
    expect((await submit()).status).toBe(409);
    const verify=root+"/issues/"+latest.id+"/ifc-check";
    expect((await osman.get(verify)).status).toBe(404);
    expect((await semih.get(verify)).body).toMatchObject({state:"present",toleranceMm:50,type:"clearance"});
    const moved=fixture("coord-mep.ifc").toString().replace("2.5,-1.,1.5","92.5,-1.,1.5");
    await upload("routing.ifc",moved);
    await jobs.drain();
    expect((await semih.get(verify)).body).toMatchObject({state:"clear"});
    await upload("routing.ifc",fixture("coord-mep-v2.ifc"));
    await jobs.drain();
    expect((await admin.get(verify)).body).toMatchObject({state:"unknown"});
    // Keep the pipe's own ID and geometry. Replacing it with the duct ID would also
    // remove a different clash and introduce it again on the following export.
    const twin=moved.split("\n").find(line=>line.startsWith("#207="))!.replace("#207=","#208=");
    await upload("routing.ifc",moved.replace("#240=",twin+"\n#240="));
    await jobs.drain();
    expect((await admin.get(verify)).body.state).toBe("unknown");
    expect(await list()).toHaveLength(2);
    await upload("routing.ifc",fixture("coord-mep.ifc"));
    await jobs.drain();
    expect((await admin.get(verify)).body.state).toBe("present");
    expect(await list()).toHaveLength(2);
    expect((await admin.get(root+"/issues/"+latest.id)).body.status).toBe("open");
    expect((await admin.patch(url+"/watch",{enabled:false})).status).toBe(200);
    expect((await admin.get(url)).body.routing).toEqual({});
    await upload("routing.ifc",fixture("coord-mep.ifc"));
    await jobs.drain();
    expect((await admin.get(verify)).body.state).toBe("pending");
    expect(await list()).toHaveLength(2);
  });

  it("creates pinned quality issues once, rechecks new versions and separates missing elements from fixes", async () => {
    const root = `/projects/${projectId}`;
    const path = root+"/model-quality";
    const sample = fixture("coord-arch.ifc").toString();
    const v1 = await upload("quality-flow.ifc",sample);
    await jobs.drain();
    const config = (await admin.get(path)).body;
    const rules = { ...config.rules, requirements:["IFCWALL:Pset_WallCommon.FireRating"] };
    expect((await admin.put(path,{ revision:config.revision, rules })).status).toBe(200);
    const report = async (vid:string) => (await admin.post(path+"/"+vid)).body;
    const first = await report(v1.versionId);
    expect(first.runId).toBeTruthy();
    expect(first.issues[0]).toMatchObject({ guid:WALL2, locatable:true, code:"property" });
    expect((await report(v1.versionId)).runId).toBe(first.runId);
    const endpoint = path+"/runs/"+first.runId;
    const userId = (await admin.get(root+"/members")).body.find((m:any)=>m.name==="Semih").userId;
    const orgs = await admin.post(root+"/companies",{name:"QA design"});
    const companyId = orgs.body.find((c:any)=>c.name==="QA design").id;
    const assign = {indices:[0],assigneeUserId:userId,priority:"high",dueDate:"2027-01-15"};
    const track = {companyId, watching:true, assignment:{assigneeUserId:userId,priority:"normal",days:5}};
    expect((await semih.put(endpoint+"/track",track)).status).toBe(403);
    expect((await osman.post(endpoint+"/assign",assign)).status).toBe(404);
    expect((await admin.post(endpoint+"/assign",{...assign,indices:[2]})).status).toBe(400);
    expect((await admin.put(endpoint+"/track",track)).status).toBe(200);
    const requests = await Promise.all([admin.post(endpoint+"/assign",assign),admin.post(endpoint+"/assign",assign)]);
    expect(requests.map(r=>r.body.created).sort()).toEqual([0,1]);
    const verified = await report(v1.versionId);
    const link = verified.links[verified.issues[0].key];
    const issue = (await admin.get(root+"/issues/"+link.id)).body;
    expect(issue).toMatchObject({priority:"high",assigneeUserId:userId,dueDate:assign.dueDate,
      viewpoint:{selection:[WALL2],fileVersionIds:[v1.versionId]}});
    expect(issue.labels).toContain("NNI-QA");
    const analyze = endpoint+"/findings/0/analyze";
    expect((await osman.post(analyze,{provider:"codex"})).status).toBe(404);
    expect((await semih.post(analyze,{provider:"claude"})).body.state).toBe("blocked");
    const mock = vi.spyOn(cli,"cliAnswer").mockResolvedValue("Repair the property");
    vi.stubEnv("HOST","127.0.0.1");
    vi.stubEnv("NNI_CLI_EMAIL","admin@7d.test");
    try {
      const preview = (await admin.post(analyze,{provider:"claude"})).body;
      expect(preview.state).toBe("preview");
      expect(JSON.stringify(preview.preview)).toContain("FireRating");
      expect(JSON.stringify(preview.preview)).not.toContain(WALL2);
      expect(mock).not.toHaveBeenCalled();
      expect((await admin.post(analyze,{provider:"claude",confirmation:preview.confirmation})).body.state).toBe("answered");
    } finally { mock.mockRestore(); vi.unstubAllEnvs(); }
    const v2 = await upload("quality-flow.ifc",sample.replace("(#130,#131)","(#131)").replaceAll("#117","#2117"));
    await jobs.drain();
    const history = async () => (await admin.get(path+"/history")).body.filter((r:any)=>r.fileId===v1.fileId);
    expect(await history()).toHaveLength(2);
    expect((await osman.get(path+"/history")).body).toEqual([]);
    const second = await report(v2.versionId);
    expect(second.links[first.issues[0].key].id).toBe(link.id);
    expect(Object.keys(second.links)).toHaveLength(2);
    expect(second.comparison).toMatchObject({base:1,remaining:1,added:1});
    expect((await admin.post(endpoint+"/assign",assign)).status).toBe(409);
    const v3 = await upload("quality-flow.ifc",sample.replace(WALL2,"3vB2YO$MX4xv5uCqZZG0A8").replace("(#134));","(#130,#134));"));
    await jobs.drain();
    expect((await history())[0]).toMatchObject({version:3,companyId,automatic:true,fixed:1,uncertain:1,score:100});
    const third = await report(v3.versionId);
    expect(third.comparison.uncertain[0].guid).toBe(WALL2);
    expect((await admin.get(root+"/issues/"+link.id)).body.status).toBe("open");
    expect((await admin.put(path+"/runs/"+third.runId+"/track",{companyId,watching:false,assignment:null})).status).toBe(200);
    await upload("quality-flow.ifc",sample);
    await jobs.drain();
    expect(await history()).toHaveLength(3);
    expect((await admin.put(path,{revision:config.revision+1,rules:config.rules})).status).toBe(200);
  }, 60000);

  it.skipIf(!hasCoordinate)("protects model sets that tests use", async () => {
    expect((await admin.del(`/projects/${projectId}/model-sets/${setId}`)).status).toBe(409);
    expect((await admin.patch(`/projects/${projectId}/model-sets/${setId}`, { items: [{ fileId: file.mep, versionId: null }] })).status).toBe(409);
  });
});

function byGuidId(list: { id: string; b: { globalId: string } }[], guid: string) {
  return list.find((c) => c.b.globalId === guid)!.id;
}
