/**
 * Platform's part of the full project export (sitekeep docs/features/PROJECT_EXPORT.md → Platform):
 * dashboard definitions with sharing, every version and their e-mail schedules, their HTML, and a CSV per
 * query run as the person who exported (a project administrator's files query leaves out a task team's
 * WIP file); a project administrator's export holds only the dashboards they see, a system
 * administrator's every dashboard.
 * Core-side test: copy to sitekeep apps/server/test/modules/platform/ when this version is pinned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PEOPLE, exportZip, install, teamProject, type Install } from "../../helpers/project-export.js";

let A: Install;
let P: Awaited<ReturnType<typeof teamProject>>;

beforeAll(async () => {
  A = await install(PEOPLE);
  P = await teamProject(A, "PLT");
});
afterAll(() => A.close());

const HTML = "<!doctype html><html><body><div id=chart></div><script>CDE.table('#chart', CDE.data.files)</script></body></html>";

describe("Platform in the project export", () => {
  it("sets up a shared dashboard with two versions and Murat's private one", async () => {
    const pid = P.pid;
    const queries = [{ id: "files", spec: { dataset: "files", fields: ["name", "folderState"], sort: [{ field: "name" }] } }];
    const d = await P.pelin.post(`/projects/${pid}/reports`, { name: "Document status", queries, html: HTML, sharing: "project" });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    const upd = await P.pelin.patch(`/projects/${pid}/reports/${d.body.id}`, { description: "Weekly", baseVersion: 1 });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);
    const mine = await P.murat.post(`/projects/${pid}/reports`, { name: "Murat private", queries: [], html: HTML, sharing: "private" });
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    // A weekly e-mail to Murat (Platform 0.7.0 rule, time zone and texts); Murat stops it for himself.
    const sch = await P.pelin.post(`/projects/${pid}/reports/${d.body.id}/schedules`, {
      frequency: "weekly",
      weekday: 3,
      time: "08:30",
      timeZone: "Europe/Istanbul",
      recipientIds: [P.muratId],
      subject: "Haftalık durum",
      message: "Bu haftanın belgeleri",
    });
    expect(sch.status, JSON.stringify(sch.body)).toBe(200);
    const sid = (await P.pelin.get(`/projects/${pid}/reports/${d.body.id}/schedules`)).body.schedules[0].id;
    expect((await P.murat.post(`/projects/${pid}/reports/${d.body.id}/schedules/${sid}/opt-out`, {})).status).toBe(200);
  });

  it("previews the dashboards the requester sees", async () => {
    const pelin = (await P.pelin.get(`/projects/${P.pid}/exports`)).body;
    expect(pelin.estimate.modules).toEqual(expect.arrayContaining([{ id: "platform", items: 1, bytes: 0, counts: { dashboards: 1, queries: 1 } }]));
    const admin = (await P.admin.get(`/projects/${P.pid}/exports`)).body;
    expect(admin.estimate.modules).toEqual(expect.arrayContaining([expect.objectContaining({ id: "platform", items: 2 })]));
  });

  it("writes the definition, versions, HTML and each query's rows as the requester sees them", async () => {
    const x = await exportZip(A, P.pelin, P.pid);
    const m = x.manifest.modules!.find((e) => e.id === "platform")!;
    expect(m).toMatchObject({ schema: "sitekeep.platform-export/1", status: "ok", counts: { dashboards: 1, queries: 1 } });
    const index = await x.json("modules/platform/index.json");
    expect(index.dashboards.map((d: any) => d.name)).toEqual(["Document status"]);
    const dir = "modules/platform/dashboards/Document status";
    const def = await x.json(`${dir}/dashboard.json`);
    expect(def).toMatchObject({ name: "Document status", description: "Weekly", sharing: "project", version: 2, owner: { email: "pelin@7d.test" } });
    expect(def.queries).toEqual([expect.objectContaining({ id: "files", csv: `${dir}/data/files.csv`, error: null })]);
    expect(await x.text(`${dir}/dashboard.html`)).toBe(HTML);
    expect(def.emailSchedules).toEqual([
      expect.objectContaining({
        frequency: "weekly",
        weekday: 3,
        sendTime: "08:30",
        timeZone: "Europe/Istanbul",
        enabled: true,
        recipients: [expect.objectContaining({ email: "murat@7d.test" })],
        roles: [],
        subject: "Haftalık durum",
        message: "Bu haftanın belgeleri",
        optedOut: [expect.objectContaining({ email: "murat@7d.test" })],
        createdBy: expect.objectContaining({ email: "pelin@7d.test" }),
        nextRunAt: expect.any(String),
      }),
    ]);
    const versions = await x.json(`${dir}/versions.json`);
    expect(versions.versions.map((v: any) => [v.version, v.description])).toEqual([
      [1, null],
      [2, "Weekly"],
    ]);
    const csv = await x.text(`${dir}/data/files.csv`);
    expect(csv).toContain("DOC-P.txt");
    // The team's WIP file is hidden from Pelin, also in the dashboard data.
    expect(csv).not.toContain("TEAM-SECRET");
    expect(x.names.some((n) => n.includes("Murat private"))).toBe(false);
    expect(await x.json("modules/platform/delegations.json")).toEqual({ delegations: [] });
  });

  it("holds every dashboard in a system administrator's export", async () => {
    const x = await exportZip(A, P.admin, P.pid);
    const index = await x.json("modules/platform/index.json");
    expect(index.dashboards.map((d: any) => d.name).sort()).toEqual(["Document status", "Murat private"]);
    expect(index.scope).toBe("full");
  });
});
