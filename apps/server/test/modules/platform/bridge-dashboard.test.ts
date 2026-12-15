/**
 * A Platform dashboard shared read-only into another project through a bridge (docs/features/PROJECT_BRIDGES.md →
 * Dashboards): the target member sees the dashboard's results computed with the source project's data as the
 * bridge's maker sees it, and nothing else of the source project; the dashboard's sharing, the maker's rights and
 * revoking close it; opening, CSV and PDF snapshot are audited with `via: "bridge"` (refreshes are not).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bridgeWorld, hasBridgeKind, type BridgeWorld } from "../../helpers/bridge-app.js";

const KIND = "platform.dashboard";

describe.skipIf(!hasBridgeKind("platform", KIND))("bridges: a dashboard (Platform)", () => {
  let w: BridgeWorld;
  let dash = "", privateDash = "", bDash = "", bridge = "";

  beforeAll(async () => {
    w = await bridgeWorld("brd");
  });
  afterAll(async () => w?.close());

  it("offers the dashboards the administrator can open, and makes the bridge", async () => {
    const { A, B, both, memberA } = w;
    for (const title of ["Kalıp eksik", "Beton numunesi", "=HYPERLINK(\"x\")"]) expect((await both.post(`/projects/${A}/issues`, { title, priority: "high" })).status).toBe(200);
    expect((await both.post(`/projects/${B}/issues`, { title: "B'nin kendi sorunu" })).status).toBe(200);
    const queries = [{ id: "list", spec: { dataset: "issues", fields: ["number", "title", "priority"], limit: 100 } }];
    const html = '<h1>Sorunlar</h1><div id="t"></div><script>CDE.table("#t", CDE.data.list)</script>';
    const d = await memberA.post(`/projects/${A}/reports`, { name: "A sorunları", queries, html, sharing: "project" });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    dash = d.body.id;
    privateDash = (await memberA.post(`/projects/${A}/reports`, { name: "Özel", queries, html, sharing: "private" })).body.id;
    bDash = (await both.post(`/projects/${B}/reports`, { name: "B panosu", queries, html, sharing: "project" })).body.id;

    const sources = (await both.get(`/projects/${A}/bridges/sources`)).body;
    const kind = sources.kinds.find((k: { kind: string }) => k.kind === KIND);
    expect(kind.label).toBe("Pano");
    expect(kind.sources.map((s: { id: string }) => s.id)).toEqual([dash]);
    // Someone else's private dashboard, another project's dashboard, options a dashboard has not.
    expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: privateDash })).status).toBe(404);
    expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: bDash })).status).toBe(404);
    expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: dash, options: { x: ["y"] } })).status).toBe(400);
    expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: "platform.nothing", sourceId: dash })).status).toBe(400);
    // A plain member of A cannot share it.
    expect((await memberA.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: dash })).status).toBe(403);
    const r = await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: dash });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ kind: KIND, kindLabel: "Pano", label: "A sorunları" });
    bridge = r.body.id;
  });

  it("shows the target member the dashboard's results from the source project, read-only", async () => {
    const { A, B, memberB } = w;
    const list = (await memberB.get(`/projects/${B}/bridges`)).body;
    expect(list.incoming).toEqual([expect.objectContaining({ id: bridge, kind: KIND, kindLabel: "Pano", label: "A sorunları" })]);
    const d = await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard`);
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body).toMatchObject({ name: "A sorunları", project: { id: A }, queryIds: ["list"] });
    expect(d.body.html).toContain("CDE.table");
    // No query specs and no rights travel.
    expect(d.body).not.toHaveProperty("queries");
    expect(d.body).not.toHaveProperty("canEdit");
    const data = await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard/data`);
    expect(data.status).toBe(200);
    expect(data.body.results.list.map((r: { title: string }) => r.title).sort()).toEqual(["=HYPERLINK(\"x\")", "Beton numunesi", "Kalıp eksik"]);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard/data`)).status).toBe(200);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard/stamp`)).body.stamp).toBe(data.body.stamp);
    const csv = await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard/csv?query=list`);
    expect(csv.status).toBe(200);
    expect(String(csv.headers["content-type"])).toContain("text/csv");
    expect(csv.body).toContain("Kalıp eksik");
    // Formula-looking text is defused.
    expect(csv.body).toContain(`"'=HYPERLINK(""x"")"`);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard/csv?query=nope`)).status).toBe(404);
    expect((await memberB.post(`/projects/${B}/bridges/${bridge}/dashboard/snapshot`)).status).toBe(200);
  });

  it("opens nothing else of the source project", async () => {
    const { A, B, C, memberB, outsider } = w;
    for (const url of [
      `/projects/${A}`,
      `/projects/${A}/reports`,
      `/projects/${A}/reports/${dash}`,
      `/projects/${A}/reports/${dash}/data`,
      `/projects/${A}/reports/${dash}/versions`,
      `/projects/${A}/reports/catalog`,
      `/projects/${A}/issues`,
      `/projects/${B}/reports/${dash}`,
      `/projects/${B}/reports/${dash}/data`,
    ])
      expect((await memberB.get(url)).status, url).toBe(404);
    expect((await memberB.post(`/projects/${A}/reports/query`, { queries: [{ id: "x", spec: { dataset: "issues" } }] })).status).toBe(404);
    // No writes through the bridge.
    expect((await memberB.patch(`/projects/${B}/bridges/${bridge}/dashboard`, { name: "x" })).status).toBe(404);
    expect((await memberB.patch(`/projects/${A}/reports/${dash}`, { name: "x" })).status).toBe(404);
    // Wrong kind's routes, another project, not a member of B.
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/files`)).status).toBe(404);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/forms`)).status).toBe(404);
    expect((await memberB.get(`/projects/${C}/bridges/${bridge}/dashboard`)).status).toBe(404);
    expect((await outsider.get(`/projects/${B}/bridges/${bridge}/dashboard`)).status).toBe(404);
  });

  it("audits opening, CSV and snapshot in both projects, not the refreshes", async () => {
    const viewed = await w.audits("report.viewed");
    expect(viewed.map((r) => `${r.project}:${r.via}`).sort()).toEqual(["A:bridge", "B:bridge"]);
    expect((await w.audits("report.exported")).filter((r) => r.via === "bridge").map((r) => r.project).sort()).toEqual(["A", "B"]);
    expect((await w.audits("report.snapshot")).map((r) => `${r.project}:${r.via}`).sort()).toEqual(["A:bridge", "B:bridge"]);
  });

  it("follows the dashboard's sharing, the maker's rights and revoking", async () => {
    const { A, B, both, memberA, memberB } = w;
    const url = `/projects/${B}/bridges/${bridge}/dashboard`;
    // The owner makes it private: the maker can no longer open it, so neither can the target.
    expect((await memberA.patch(`/projects/${A}/reports/${dash}`, { sharing: "private" })).status).toBe(200);
    expect((await memberB.get(url)).status).toBe(404);
    expect((await memberB.get(`${url}/data`)).status).toBe(404);
    expect((await memberA.patch(`/projects/${A}/reports/${dash}`, { sharing: "project" })).status).toBe(200);
    expect((await memberB.get(`${url}/data`)).status).toBe(200);
    await w.setAdminOfA("both", false);
    expect((await memberB.get(`${url}/data`)).status).toBe(404);
    expect((await memberB.get(`/projects/${B}/bridges`)).body.incoming).toEqual([]);
    await w.setAdminOfA("both", true);
    expect((await memberB.get(`${url}/data`)).status).toBe(200);
    expect((await both.del(`/projects/${A}/bridges/${bridge}`)).status).toBe(200);
    expect((await memberB.get(url)).status).toBe(404);
    expect((await memberB.get(`${url}/csv?query=list`)).status).toBe(404);
    expect((await w.audits("bridge.revoked")).map((r) => r.project).sort()).toEqual(["A", "B"]);
    expect((await w.audits("bridge.created")).map((r) => r.project).sort()).toEqual(["A", "B"]);
  });
});
