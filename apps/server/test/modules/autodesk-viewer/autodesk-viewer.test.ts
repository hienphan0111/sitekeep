/**
 * Autodesk Viewer module with Connect (capability connect.autodesk, Connect >= 0.12.0): a SiteKeep file version whose
 * copy is in ACC (imported or pushed) opens through the module's derivative proxy with the project's ACC connection;
 * the connection's token never reaches an answer. Also: the version's state in ACC, the viewer frame's CSP and the
 * Railway assets. No call leaves the process: fetch is mocked.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { encryptSecret } from "../../../src/core/platform/secrets.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";
import { openDb, type DbHandle } from "../../../src/db/index.js";
import { fileVersions, files, folders, projectMembers, users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { moduleIds } from "../../../src/app/modules.js";
import { autodeskConnections, autodeskFileImports, autodeskFilePushes, autodeskFolderMappings } from "@sitekeephq/sitekeep-ee-connect/internal/schema-tables.js";

const ready = moduleIds().includes("autodesk-viewer") && moduleIds().includes("connect");
const CDN = "https://cdn.derivative.autodesk.com";
const CONN_TOKEN = "conn-token-SECRET-may-write";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const urnOf = (versionId: string) => Buffer.from(versionId).toString("base64url");

const seen: { url: string; auth: string | undefined }[] = [];
let answer: (url: URL, body: string) => Response = () => json({ message: "unexpected" }, 500);

describe.skipIf(!ready)("Autodesk Viewer", () => {
  const key = Buffer.alloc(32, 21);
  let handle: DbHandle;
  let app: FastifyInstance;
  let dataDir: string;
  let admin: string;
  let member: string;
  let memberId: string;
  let pid: string;

  const call = (method: "GET" | "POST", url: string, as: string, payload?: unknown) =>
    app.inject({ method, url: `/api/v1${url}`, headers: { cookie: as }, ...(payload !== undefined ? { payload } : {}) });
  const login = async (email: string) => {
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "Sifre-1234567" } });
    return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  };

  beforeAll(async () => {
    dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-autodesk-viewer-"));
    handle = await openDb("memory://");
    const storage = new LocalStorage(path.join(dataDir, "storage"));
    app = await buildApp({
      db: handle.db,
      storage,
      jobs: new JobQueue(handle.db, storage),
      secretKey: key,
      webUrl: "https://app.sitekeep.test",
      autodeskAuth: { clientId: "viewer-client", clientSecret: "s", callbackUrl: "https://app.sitekeep.test/api/v1/integrations/autodesk/callback" },
    });
    const hash = await hashPassword("Sifre-1234567");
    const [a, m] = await handle.db
      .insert(users)
      .values([
        { email: "admin@viewer.test", name: "Admin", passwordHash: hash, isAdmin: true },
        { email: "uye@viewer.test", name: "Üye", passwordHash: hash },
        { email: "disari@viewer.test", name: "Dışarı", passwordHash: hash },
      ])
      .returning();
    memberId = m!.id;
    admin = await login("admin@viewer.test");
    pid = (await call("POST", "/projects", admin, { code: "AV", name: "Autodesk Viewer", template: "empty" })).json().id;
    await handle.db.insert(projectMembers).values({ projectId: pid, userId: memberId });
    member = await login("uye@viewer.test");
    void a;
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    seen.length = 0;
    answer = () => json({ message: "unexpected" }, 500);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
      seen.push({ url: url.toString(), auth: headers.authorization });
      return answer(url, init?.body ? String(init.body) : "");
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
    await handle?.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("no per-person Autodesk sign-in or hub browsing any more", async () => {
    for (const [method, url] of [["POST", "sign-in"], ["GET", "token"], ["GET", "hubs"]] as const)
      expect((await call(method, `/projects/${pid}/autodesk-viewer/${url}`, member, method === "POST" ? {} : undefined)).statusCode).toBe(404);
    const status = (await call("GET", `/projects/${pid}/autodesk-viewer/status`, member)).json();
    expect(status).toMatchObject({ connect: true, configured: true, connection: "none", canManageConnection: false });
    expect(status).not.toHaveProperty("signedIn");
    expect((await call("GET", `/projects/${pid}/autodesk-viewer/status`, admin)).json().canManageConnection).toBe(true);
  });

  it("serves the viewer frame with its own CSP that allows Autodesk's viewer only", async () => {
    const res = await app.inject({ method: "GET", url: "/ee/autodesk-viewer/frame" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval' https://developer.api.autodesk.com");
    // The model comes through SiteKeep's proxy: no derivative host, no WebSocket in the frame's CSP.
    expect(res.headers["content-security-policy"]).not.toMatch(/cdn\.derivative|wss:/);
    expect(res.body).toMatch(/viewers\/7\.\d+\.\d+\/style\.min\.css/);
    expect((await app.inject({ method: "GET", url: "/ee/autodesk-viewer/frame/index.js" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/ee/autodesk-viewer/frame/..%2Fpackage.json" })).statusCode).toBe(404);
  });

  it("serves the Railway environment's assets from the file storage, signed in, allowlisted, cached for good", async () => {
    const base = "/ee/autodesk-viewer/assets/railway/v1/";
    const sky = "hdri/farm_field_puresky_2k.jpg";
    // The storage key the route reads: shared/autodesk-viewer/railway/v1/<path> under the storage root (bucket: prefix/…).
    const dir = path.join(dataDir, "storage", "shared/autodesk-viewer/railway/v1/hdri");
    expect((await app.inject({ method: "GET", url: base + sky, headers: { cookie: member } })).statusCode).toBe(404);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "farm_field_puresky_2k.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const anonymous = await app.inject({ method: "GET", url: base + sky });
    expect(anonymous.statusCode).toBe(401);
    const res = await app.inject({ method: "GET", url: base + sky, headers: { cookie: member } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(res.rawPayload).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const again = await app.inject({ method: "GET", url: base + sky, headers: { cookie: member, "if-none-match": String(res.headers.etag) } });
    expect(again.statusCode).toBe(304);
    for (const p of ["hdri/other.jpg", "..%2F..%2Fprojects", "%2e%2e/%2e%2e/secret"])
      expect((await app.inject({ method: "GET", url: base + p, headers: { cookie: member } })).statusCode).toBe(404);
    // Same origin: the frame's CSP names no asset host.
    const csp = String((await app.inject({ method: "GET", url: "/ee/autodesk-viewer/frame" })).headers["content-security-policy"]);
    expect(csp).toMatch(/img-src 'self' data: blob: https:\/\/developer\.api\.autodesk\.com;/);
    const status = await call("GET", `/projects/${pid}/autodesk-viewer/status`, member);
    expect(status.json().railwayAssets).toBe(base);
  });

  describe("a file version in ACC", () => {
    let folderId: string;
    let connectionId: string;

    async function version(name: string) {
      const [f] = await handle.db.insert(files).values({ projectId: pid, folderId, name }).returning();
      const [v] = await handle.db.insert(fileVersions).values({ fileId: f!.id, version: 1, storageKey: `k-${name}`, size: 1, sha256: "x" }).returning();
      return { fileId: f!.id, versionId: v!.id };
    }

    beforeAll(async () => {
      [{ id: folderId }] = await handle.db.select({ id: folders.id }).from(folders).where(eq(folders.projectId, pid)).limit(1) as [{ id: string }];
      const [c] = await handle.db
        .insert(autodeskConnections)
        .values({
          projectId: pid,
          clientId: "viewer-client",
          externalProjectId: "b.proj",
          externalProjectName: "T1 Hattı",
          externalHubId: "b.hub",
          region: "EMEA",
          status: "ready",
          outboundEnabledAt: new Date(),
          accessTokenEnc: encryptSecret(key, CONN_TOKEN),
          refreshTokenEnc: encryptSecret(key, "refresh"),
          tokenExpiresAt: new Date(Date.now() + 3600_000),
          scopes: ["data:read", "data:write"],
        })
        .returning();
      connectionId = c!.id;
    });

    it("the project's connection is what the tab reports", async () => {
      expect((await call("GET", `/projects/${pid}/autodesk-viewer/status`, member)).json().connection).toBe("ready");
    });

    it("a version pushed to ACC: pushed, with ACC's translation progress read with the connection; nothing is translated by us", async () => {
      const { fileId, versionId } = await version("Model.rvt");
      await handle.db.insert(autodeskFilePushes).values({ connectionId, projectId: pid, fileId, fileVersionId: versionId, name: "Model.rvt", status: "done", externalItemId: "urn:item", externalVersionId: "urn:ver?version=1" });
      answer = (url) => (url.pathname.includes("/manifest") ? json({ status: "inprogress", progress: "40% complete", derivatives: [] }) : json({}, 404));
      const res = await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, admin);
      expect(res.json()).toMatchObject({ name: "Model.rvt", source: "pushed", connection: "ready", origin: { urn: urnOf("urn:ver?version=1"), region: "EMEA", exact: true }, derivative: { status: "inprogress", progress: 40 }, proxyBase: null });
      expect(res.body).not.toContain(CONN_TOKEN);
      // EMEA manifests are read from the EU endpoint with the connection's token; never a POST (no translation job).
      expect(seen.every((s) => !s.url.includes("/job"))).toBe(true);
      expect(seen.find((s) => s.url.includes("/modelderivative/v2/regions/eu/designdata/"))?.auth).toBe(`Bearer ${CONN_TOKEN}`);
    });

    it("a translated version opens through the proxy: bound to its URN, the token added on the server only", async () => {
      const { fileId, versionId } = await version("Istasyon.rvt");
      const accVersion = "urn:adsk.wipemea:fs.file:vf.ist?version=3";
      const urn = urnOf(accVersion);
      const root = "urn:adsk.fluent:fs.file:autodesk-360-translation-storage-prod/acct1/";
      await handle.db.insert(autodeskFileImports).values({ connectionId, projectId: pid, externalItemId: "urn:i3", externalVersionId: accVersion, name: "Istasyon.rvt", targetFolderId: folderId, status: "done", fileId, fileVersionId: versionId });
      answer = (url) => {
        if (url.hostname === "developer.api.autodesk.com") return json({ status: "success", progress: "complete", derivatives: [] });
        if (url.pathname === `/regions/eu/modeldata/manifest/${urn}`) return json({ urn, derivatives: [{ role: "viewable", otg_manifest: { paths: { version_root: `${root}${urn}/`, shared_root: root } } }] });
        if (url.pathname.startsWith("/regions/eu/modeldata/file/") || url.pathname.startsWith("/regions/eu/cdn/")) return new Response("bytes", { status: 200 });
        return json({}, 404);
      };
      const state = (await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, admin)).json();
      expect(state).toMatchObject({ source: "imported", derivative: { status: "ready" }, proxyBase: `/ee/autodesk-viewer/aps/${pid}/${versionId}` });
      seen.length = 0;
      const get = (p: string, as = admin) => app.inject({ method: "GET", url: `${state.proxyBase}${p}`, headers: { cookie: as } });
      const manifest = await get(`/regions/eu/modeldata/manifest/${urn}`);
      expect(manifest.statusCode).toBe(200);
      const file = await get(`/regions/eu/modeldata/file/${root}${urn}/output/otg/0/otg_model.json`);
      expect(file.statusCode).toBe(200);
      const blob = await get("/regions/eu/cdn/7f/acct1/g/0a1b2c3d4e5f");
      expect(blob.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
      for (const r of [manifest, file, blob]) expect(`${r.body}${JSON.stringify(r.headers)}`).not.toContain(CONN_TOKEN);
      expect(seen.map((s) => [new URL(s.url).origin, s.auth])).toEqual(Array(3).fill([CDN, `Bearer ${CONN_TOKEN}`]));
      // Another model, other services, no session, a member without the folder, someone outside the project: refused, Autodesk not asked.
      seen.length = 0;
      expect((await get(`/regions/eu/modeldata/manifest/${urnOf("urn:adsk.wipemea:fs.file:vf.other?version=1")}`)).statusCode).toBe(403);
      expect((await get("/data/v1/projects/b.proj/items")).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: `${state.proxyBase}/regions/eu/modeldata/manifest/${urn}` })).statusCode).toBe(401);
      expect((await get(`/regions/eu/modeldata/manifest/${urn}`, member)).statusCode).toBe(404);
      expect((await get(`/regions/eu/modeldata/manifest/${urn}`, await login("disari@viewer.test"))).statusCode).toBe(404);
      expect(seen).toHaveLength(0);
    });

    it("a version brought from ACC: imported", async () => {
      const { fileId, versionId } = await version("Plan.dwg");
      await handle.db.insert(autodeskFileImports).values({ connectionId, projectId: pid, externalItemId: "urn:i2", externalVersionId: "urn:v2?version=3", name: "Plan.dwg", targetFolderId: folderId, status: "done", fileId, fileVersionId: versionId });
      answer = () => json({ status: "success", progress: "complete", derivatives: [] });
      const res = await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, admin);
      expect(res.json()).toMatchObject({ source: "imported", origin: { versionNumber: 3 }, derivative: { status: "ready" } });
    });

    it("not in ACC: the mapping that would send it, and no call to Autodesk", async () => {
      const { versionId } = await version("Other.rvt");
      await handle.db.insert(autodeskFolderMappings).values({ connectionId, projectId: pid, folderId, externalFolderId: "urn:f", externalFolderPath: "Project Files/Models", direction: "out", pushStates: ["shared", "published"] });
      const res = await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, admin);
      expect(res.json()).toMatchObject({ source: "none", origin: null, proxyBase: null, mapping: { externalFolderPath: "Project Files/Models", outboundEnabled: true } });
      expect(seen).toHaveLength(0);
    });

    it("someone outside the project sees nothing", async () => {
      const outsider = await login("disari@viewer.test");
      const { versionId } = await version("Secret.rvt");
      expect((await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, outsider)).statusCode).toBe(404);
    });

    it("the model list: Autodesk files of Dokümanlar with their ACC state, in bulk, Revit first; members see what Dokümanlar shows them", async () => {
      const ready = await version("L-Ready.rvt");
      const going = await version("L-Going.rvt");
      const nwd = await version("L-Coord.nwd");
      const ifcOut = await version("L-Out.ifc");
      const ifcIn = await version("L-In.ifc");
      const pdf = await version("L-Report.pdf");
      const failed = await version("L-Bad.rvt");
      await handle.db.insert(autodeskFileImports).values([
        { connectionId, projectId: pid, externalItemId: "urn:l1", externalVersionId: "urn:l1?version=2", name: "L-Ready.rvt", targetFolderId: folderId, status: "done", fileId: ready.fileId, fileVersionId: ready.versionId },
        { connectionId, projectId: pid, externalItemId: "urn:l5", externalVersionId: "urn:l5?version=1", name: "L-In.ifc", targetFolderId: folderId, status: "done", fileId: ifcIn.fileId, fileVersionId: ifcIn.versionId },
        { connectionId, projectId: pid, externalItemId: "urn:l7", externalVersionId: "urn:l7?version=1", name: "L-Bad.rvt", targetFolderId: folderId, status: "done", fileId: failed.fileId, fileVersionId: failed.versionId },
      ]);
      await handle.db.insert(autodeskFilePushes).values({ connectionId, projectId: pid, fileId: going.fileId, fileVersionId: going.versionId, name: "L-Going.rvt", status: "running" });
      answer = (url) => {
        if (!url.pathname.includes("/manifest")) return json({}, 404);
        if (url.pathname.includes(urnOf("urn:l7?version=1"))) return json({ status: "failed", progress: "complete", derivatives: [{ status: "failed", messages: [{ type: "error", message: "Revit file is corrupt" }] }] });
        if (url.pathname.includes(urnOf("urn:l5?version=1"))) return json({ status: "inprogress", progress: "60% complete", derivatives: [] });
        return json({ status: "success", progress: "complete", derivatives: [] });
      };
      const res = await call("GET", `/projects/${pid}/autodesk-viewer/models`, admin);
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain(CONN_TOKEN);
      expect(res.body).not.toContain("urn:l1");
      const list = res.json() as { rows: { name: string; badge: string; progress: number | null; fileId: string; versionId: string }[]; moving: boolean };
      const mine = list.rows.filter((r) => r.name.startsWith("L-"));
      // Revit first, then Navisworks, then other formats in ACC; IFC not in ACC and PDF are not listed.
      expect(mine.map((r) => r.name)).toEqual(["L-Bad.rvt", "L-Going.rvt", "L-Ready.rvt", "L-Coord.nwd", "L-In.ifc"]);
      expect(Object.fromEntries(mine.map((r) => [r.name, r.progress === null ? r.badge : `${r.badge} ${r.progress}`]))).toEqual({
        "L-Bad.rvt": "failed",
        "L-Going.rvt": "pushing",
        "L-Ready.rvt": "ready",
        "L-Coord.nwd": "not_in_acc",
        "L-In.ifc": "translating 60",
      });
      expect(mine.find((r) => r.name === "L-Ready.rvt")).toMatchObject({ fileId: ready.fileId, versionId: ready.versionId });
      expect(list.moving).toBe(true);
      void ifcOut;
      void pdf;
      // ACC's manifests with the connection's token, never a translation job; one each, then held briefly.
      const asked = seen.filter((x) => x.url.includes("/manifest"));
      expect(asked.every((x) => x.auth === `Bearer ${CONN_TOKEN}`)).toBe(true);
      expect(seen.every((x) => !x.url.includes("/job"))).toBe(true);
      seen.length = 0;
      await call("GET", `/projects/${pid}/autodesk-viewer/models`, admin);
      expect(seen.filter((x) => x.url.includes(urnOf("urn:l1?version=2")))).toHaveLength(0);
      // A member without the folder sees none of them; someone outside the project nothing at all.
      const forMember = (await call("GET", `/projects/${pid}/autodesk-viewer/models`, member)).json() as { rows: unknown[] };
      expect(forMember.rows).toEqual([]);
      expect((await call("GET", `/projects/${pid}/autodesk-viewer/models`, await login("disari@viewer.test"))).statusCode).toBe(404);
    });

    it("a connection that needs a new sign-in: said plainly, nothing to open", async () => {
      await handle.db.update(autodeskConnections).set({ status: "needs_reauth" }).where(eq(autodeskConnections.id, connectionId));
      const { fileId, versionId } = await version("Later.rvt");
      await handle.db.insert(autodeskFileImports).values({ connectionId, projectId: pid, externalItemId: "urn:i4", externalVersionId: "urn:v4?version=1", name: "Later.rvt", targetFolderId: folderId, status: "done", fileId, fileVersionId: versionId });
      const res = (await call("GET", `/projects/${pid}/autodesk-viewer/versions/${versionId}/state`, admin)).json();
      expect(res).toMatchObject({ connection: "needs_reauth", proxyBase: null });
      expect((await call("GET", `/projects/${pid}/autodesk-viewer/status`, admin)).json().connection).toBe("needs_reauth");
    });
  });
});
