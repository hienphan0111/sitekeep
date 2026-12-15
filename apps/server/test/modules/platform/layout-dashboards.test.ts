/**
 * Platform 0.8.0: widget dashboards. A dashboard can hold a structured layout (widgets with a type,
 * a title, a query and options) that the server validates and compiles into the html + queries every
 * other part reads (frame, live refresh, bridges, export, PDF, MCP). "Blank" is an empty layout,
 * widget templates create layouts, versions and restore keep the layout, HTML given without a layout
 * turns it into a custom HTML dashboard, a repaired query goes back into its widget, the project export
 * carries the layout and the scheduled e-mail's PDF uses the widget titles and table headers.
 * Core-side test: copy to sitekeep apps/server/test/modules/platform/ when this version is pinned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { moduleAtLeast } from "../../helpers/modules.js";
import { PEOPLE, exportZip, teamProject, type Client, type Install } from "../../helpers/project-export.js";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "../../../src/app/build-app.js";
import { hashPassword } from "../../../src/core/security/auth.js";
import { openDb } from "../../../src/db/index.js";
import { users } from "../../../src/db/schema.js";
import { JobQueue } from "../../../src/jobs/queue.js";
import { LocalStorage } from "../../../src/core/platform/storage.js";
import { runDueReminders } from "../../../src/workflow/reminders.js";
import { extractPdfText } from "../../../src/docintel/extract.js";

const ON = moduleAtLeast("platform", "0.8.0");
const MARKER = "<!-- sitekeep:layout v1 -->";

const sent: SendMailOptions[] = [];
const json = nodemailer.createTransport({ jsonTransport: true });
const capture = {
  sendMail: async (m: SendMailOptions) => {
    sent.push({ ...m, attachments: (m.attachments ?? []).map((a) => ({ ...a })) });
    return json.sendMail(m);
  },
} as unknown as Transporter;

let A: Install;
let P: Awaited<ReturnType<typeof teamProject>>;

beforeAll(async () => {
  if (!ON) return;
  const dir = mkdtempSync(path.join(os.tmpdir(), "sk-layout-"));
  const { handle, app, jobs, storage } = await (async () => {
    const handle = await openDb("memory://");
    const storage = new LocalStorage(path.join(dir, "storage"));
    const jobs = new JobQueue(handle.db, storage);
    const app = await buildApp({
      db: handle.db,
      storage,
      jobs,
      secretKey: Buffer.alloc(32, 7),
      oauth: { publicUrl: "https://cde.example.test" },
      mailer: { transport: capture, from: "sitekeep@example.test", host: "mail.example.test:587" },
      closeout: { minFreeBytes: 0, maxBytes: null, retentionDays: 7 },
    });
    return { handle, app, jobs, storage };
  })();
  const passwordHash = await hashPassword("Sifre-1234567");
  await handle.db.insert(users).values(PEOPLE.map((p) => ({ ...p, passwordHash, isAdmin: !!p.isAdmin })));
  A = {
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
  P = await teamProject(A, "LAY");
});
afterAll(() => A?.close());

const filesTable = {
  id: "docs",
  type: "table",
  title: "Published documents",
  query: { dataset: "files", fields: ["name", "folderState"], sort: [{ field: "name" }] },
  options: { columns: [{ field: "name", label: "Document" }, { field: "folderState" }] },
  layout: { w: 12 },
};
const countKpi = {
  id: "total",
  type: "kpi",
  title: "Files",
  query: { dataset: "files", metrics: [{ op: "count" }] },
  options: {},
  layout: { w: 3 },
};

describe.skipIf(!ON)("Platform: widget dashboards", () => {
  let pelin: Client;
  let rid: string;
  const url = () => `/projects/${P.pid}/reports/${rid}`;

  beforeAll(() => {
    pelin = P.pelin;
  });

  it("'Blank' creates an empty widget layout", async () => {
    const r = await pelin.post(`/projects/${P.pid}/reports`, { name: "Blank one" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.layout).toEqual({ version: 1, widgets: [] });
    expect(r.body.queries).toEqual([]);
    expect(r.body.html).toContain(MARKER);
  });

  it("compiles a layout into html and queries (query id = widget id), with only the CDE runtime", async () => {
    const r = await pelin.post(`/projects/${P.pid}/reports`, {
      name: "Widgets",
      sharing: "project",
      layout: { version: 1, widgets: [countKpi, { id: "intro", type: "text", options: { text: "Hello <b>team</b>" }, layout: { w: 12 } }] },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    rid = r.body.id;
    expect(r.body.queries).toEqual([{ id: "total", spec: countKpi.query }]);
    expect(r.body.html).toContain(MARKER);
    expect(r.body.html).toContain('id="w-total"');
    expect(r.body.html).toContain("CDE.onData");
    // Text widgets are escaped, never raw HTML.
    expect(r.body.html).toContain("Hello &lt;b&gt;team&lt;/b&gt;");
    expect(r.body.html).not.toMatch(/fetch\(|XMLHttpRequest|<b>team/);
    // The compiled queries run like any dashboard's.
    const data = await pelin.post(`/projects/${P.pid}/reports/query`, { queries: r.body.queries });
    expect(data.status, JSON.stringify(data.body)).toBe(200);
    expect(data.body.errors).toEqual({});
    expect(data.body.results.total[0]).toMatchObject({ count: expect.any(Number) });
  });

  it("rejects an invalid layout with 400 and what is wrong", async () => {
    const bad = [
      { version: 2, widgets: [] },
      { version: 1, widgets: [countKpi, countKpi] },
      { version: 1, widgets: [{ ...countKpi, type: "gauge" }] },
      { version: 1, widgets: [{ ...countKpi, options: { tone: "red", script: "x" } }] },
      { version: 1, widgets: [{ ...filesTable, query: { dataset: "files", fields: ["nope"] } }] },
    ];
    for (const layout of bad) {
      const r = await pelin.patch(url(), { layout });
      expect(r.status, JSON.stringify(layout)).toBe(400);
    }
    // Nothing was saved.
    expect((await pelin.get(url())).body.version).toBe(1);
  });

  it("a new layout is a new version; versions and restore keep the layout", async () => {
    const r = await pelin.patch(url(), { layout: { version: 1, widgets: [countKpi, filesTable] }, baseVersion: 1 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.version).toBe(2);
    expect(r.body.queries.map((q: any) => q.id)).toEqual(["total", "docs"]);
    expect(r.body.html).toContain('id="w-docs"');
    const v1 = await pelin.get(`${url()}/versions/1`);
    expect(v1.body.layout.widgets.map((w: any) => w.id)).toEqual(["total", "intro"]);
    const back = await pelin.post(`${url()}/versions/1/restore`, {});
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.version).toBe(3);
    expect(back.body.layout.widgets.map((w: any) => w.id)).toEqual(["total", "intro"]);
    const again = await pelin.post(`${url()}/versions/2/restore`, {});
    expect(again.body.layout.widgets.map((w: any) => w.id)).toEqual(["total", "docs"]);
  });

  it("renaming recompiles the print title", async () => {
    const r = await pelin.patch(url(), { name: "Document widgets" });
    expect(r.status).toBe(200);
    expect(r.body.html).toContain("Document widgets");
    expect(r.body.layout.widgets).toHaveLength(2);
  });

  it("a repaired query given alone goes into its widget", async () => {
    const spec = { dataset: "files", fields: ["name"], sort: [{ field: "name", dir: "desc" }] };
    const r = await pelin.patch(url(), { queries: [{ id: "total", spec: countKpi.query }, { id: "docs", spec }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.layout.widgets.find((w: any) => w.id === "docs").query).toEqual(spec);
    expect(r.body.queries.find((q: any) => q.id === "docs").spec).toEqual(spec);
  });

  it("widget templates create widget dashboards; HTML templates stay custom HTML", async () => {
    const catalog = (await pelin.get(`/projects/${P.pid}/reports/catalog`)).body;
    const byId = new Map<string, any>(catalog.templates.map((t: any) => [t.id, t]));
    expect(byId.get("issue-status").layout.widgets.length).toBeGreaterThan(0);
    expect(byId.get("issue-ageing").layout).toBeUndefined();
    const t = await pelin.post(`/projects/${P.pid}/reports`, { templateId: "issue-status" });
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(t.body.layout).toEqual(byId.get("issue-status").layout);
    expect(t.body.queries).toEqual(byId.get("issue-status").queries);
    const h = await pelin.post(`/projects/${P.pid}/reports`, { templateId: "issue-ageing" });
    expect(h.body.layout).toBeNull();
  });

  it("the project export carries the layout in the definition and the versions", async () => {
    const x = await exportZip(A, pelin, P.pid);
    const dir = "modules/platform/dashboards/Document widgets";
    const def = await x.json(`${dir}/dashboard.json`);
    expect(def.layout.widgets.map((w: any) => w.id)).toEqual(["total", "docs"]);
    const versions = await x.json(`${dir}/versions.json`);
    expect(versions.versions.map((v: any) => v.layout?.widgets.length ?? null)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(await x.text(`${dir}/dashboard.html`)).toContain(MARKER);
  });

  it("the scheduled e-mail's PDF uses the widget titles and the table's headers", async () => {
    const s = await pelin.post(`${url()}/schedules`, { frequency: "daily", time: "07:00", timeZone: "Europe/Istanbul", recipientIds: [P.muratId] });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    // Header names on the table widget.
    const d = (await pelin.get(url())).body;
    const widgets = d.layout.widgets.map((w: any) => (w.id === "docs" ? { ...filesTable, query: { ...filesTable.query } } : w));
    expect((await pelin.patch(url(), { layout: { version: 1, widgets } })).status).toBe(200);
    sent.length = 0;
    const next = new Date(s.body.schedules[0].nextRunAt);
    await runDueReminders(A.handle.db, new Date(next.getTime() + 60_000));
    await A.jobs.drain();
    const mail = sent.find((m) => m.to === "murat@7d.test");
    expect(mail).toBeTruthy();
    const att = (mail!.attachments as { content: Buffer }[])[0]!;
    const out = await extractPdfText({ data: new Uint8Array(att.content) }, { maxPages: 20 });
    const text = out.pages.map((p) => p.items.map((i) => i.s).join("\n")).join("\n");
    expect(text).toContain("Published documents");
    expect(text).toContain("Files");
    expect(text).toContain("Document");
    expect(text).not.toContain("files · docs");
  });

  it("HTML given without a layout makes it a custom HTML dashboard; a layout makes it widgets again", async () => {
    const html = "<div id=x></div><script>CDE.table('#x', CDE.data.docs)</script>";
    const r = await pelin.patch(url(), { html });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.layout).toBeNull();
    expect(r.body.html).toBe(html);
    expect(r.body.queries.map((q: any) => q.id)).toEqual(["total", "docs"]);
    const w = await pelin.patch(url(), { layout: { version: 1, widgets: [countKpi] } });
    expect(w.body.layout.widgets).toHaveLength(1);
    expect(w.body.queries.map((q: any) => q.id)).toEqual(["total"]);
    const off = await pelin.patch(url(), { layout: null });
    expect(off.body.layout).toBeNull();
    expect(off.body.html).toContain(MARKER);
  });

  it("other members open it like any shared dashboard", async () => {
    const r = await P.murat.get(url());
    expect(r.status).toBe(200);
    expect(r.body.canEdit).toBe(false);
  });
});
