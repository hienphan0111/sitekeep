/**
 * A Field form template's released records shared read-only into another project through a bridge
 * (docs/features/PROJECT_BRIDGES.md → Form records): only records of the chosen states (default approved) of that
 * template cross, with their answers, photos and PDF; drafts never; a newly approved record appears by itself;
 * everything else of the source project stays 404; the maker's rights and revoking close it; reads are audited
 * with `via: "bridge"` in both projects.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bridgeWorld, hasBridgeKind, type BridgeWorld } from "../../helpers/bridge-app.js";

const KIND = "field.forms";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

describe.skipIf(!hasBridgeKind("field", KIND))("bridges: form records (Field)", () => {
  let w: BridgeWorld;
  let tpl = "", other = "", bridge = "";
  let approved = "", draft = "", inReview = "", otherApproved = "", photo = "", draftPhoto = "";

  beforeAll(async () => {
    w = await bridgeWorld("brf");
  });
  afterAll(async () => w?.close());

  const schema = {
    sections: [
      {
        id: "s",
        title: "Kontrol",
        items: [
          { id: "not", type: "text", label: "Not" },
          { id: "kalip", type: "yes_no", label: "Kalıp uygun mu?" },
          { id: "foto", type: "photo", label: "Fotoğraf" },
        ],
      },
    ],
  };

  /** A form of `templateId` filled by memberA; `approve` runs it through the approval flow (approver: both). */
  async function form(templateId: string, date: string, to: "draft" | "in_review" | "approved", withPhoto = false) {
    const { A, memberA, both } = w;
    const f = (await memberA.post(`/projects/${A}/forms`, { templateId, formDate: date })).body;
    let att: string | null = null;
    if (withPhoto) {
      const up = await memberA.upload(`/projects/${A}/forms/${f.id}/attachments`, { itemId: "foto" }, { name: "foto.png", data: PNG });
      expect(up.status, JSON.stringify(up.body)).toBe(200);
      att = up.body.id;
    }
    const values = { not: `Form ${date}`, kalip: "yes", ...(att ? { foto: [att] } : {}) };
    if (to === "draft") {
      expect((await memberA.patch(`/projects/${A}/forms/${f.id}`, { values })).status).toBe(200);
      return { id: f.id as string, att };
    }
    const s = await memberA.post(`/projects/${A}/forms/${f.id}/submit`, { values });
    expect(s.body.status, JSON.stringify(s.body)).toBe("in_review");
    if (to === "approved") expect((await both.post(`/projects/${A}/forms/${f.id}/review`, { outcome: "approved" })).body).toMatchObject({ status: "closed", lastOutcome: "approved" });
    return { id: f.id as string, att };
  }

  it("sets up a template with an approval flow and records in every state", async () => {
    const { A, admin, ids } = w;
    const wf = await admin.post(`/projects/${A}/workflow-templates`, {
      kind: "form",
      name: "Onay",
      steps: [{ name: "Kontrol", assignees: [{ type: "user", id: ids.both }], rule: "any", days: 2, outcomes: ["approved", "rejected"] }],
    });
    expect(wf.status, JSON.stringify(wf.body)).toBe(200);
    const t = await admin.post(`/projects/${A}/form-templates`, { code: "KK", name: "Kalıp kontrol", schema, workflowTemplateId: wf.body.id });
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    tpl = t.body.id;
    other = (await admin.post(`/projects/${A}/form-templates`, { code: "DG", name: "Diğer", schema, workflowTemplateId: wf.body.id })).body.id;
    ({ id: approved, att: photo } = (await form(tpl, "2026-11-01", "approved", true)) as { id: string; att: string });
    ({ id: draft, att: draftPhoto } = (await form(tpl, "2026-11-02", "draft", true)) as { id: string; att: string });
    inReview = (await form(tpl, "2026-11-03", "in_review")).id;
    otherApproved = (await form(other, "2026-11-04", "approved")).id;
  });

  it("shares a template with the chosen states (default approved; never drafts)", async () => {
    const { A, B, both } = w;
    const kind = (await both.get(`/projects/${A}/bridges/sources`)).body.kinds.find((k: { kind: string }) => k.kind === KIND);
    expect(kind).toMatchObject({ label: "Form kayıtları", options: [{ key: "statuses", default: ["approved"] }] });
    expect(kind.options[0].choices.map((c: { value: string }) => c.value)).toEqual(["approved", "closed", "in_review", "submitted"]);
    expect(kind.sources.map((s: { label: string }) => s.label)).toEqual(["DG · Diğer", "KK · Kalıp kontrol"]);
    for (const options of [{ statuses: ["draft"] }, { statuses: [] }, { statuses: ["approved"], extra: ["x"] }])
      expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: tpl, options })).status, JSON.stringify(options)).toBe(400);
    // A form id is not a template.
    expect((await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: approved })).status).toBe(404);
    const r = await both.post(`/projects/${A}/bridges`, { targetProjectId: B, kind: KIND, sourceId: tpl });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ kind: KIND, label: "KK · Kalıp kontrol", options: { statuses: ["approved"] }, optionsLabel: "Onaylı" });
    bridge = r.body.id;
    const created = await w.audits("bridge.created");
    expect(created.map((c) => c.project).sort()).toEqual(["A", "B"]);
    expect(created[0]!.details).toMatchObject({ kind: KIND, options: { statuses: ["approved"] } });
  });

  it("lets the target member read the approved records only", async () => {
    const { B, memberB } = w;
    const base = `/projects/${B}/bridges/${bridge}/forms`;
    const list = await memberB.get(base);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.template).toEqual({ code: "KK", name: "Kalıp kontrol" });
    expect(list.body.forms.map((f: { id: string }) => f.id)).toEqual([approved]);
    const d = await memberB.get(`${base}/${approved}`);
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ status: "closed", outcome: "approved", values: { not: "Form 2026-11-01", kalip: "yes" }, attachments: [expect.objectContaining({ id: photo })] });
    expect(d.body.approvals.length).toBeGreaterThan(0);
    expect(d.body).not.toHaveProperty("issueLinks");
    expect(d.body).not.toHaveProperty("canEdit");
    const img = await memberB.get(`${base}/${approved}/attachments/${photo}`);
    expect(img.status).toBe(200);
    expect(String(img.headers["content-type"])).toBe("image/png");
    expect((await memberB.get(`${base}/${approved}/attachments/${photo}?download=1`)).status).toBe(200);
    const pdf = await memberB.get(`${base}/${approved}/pdf`);
    expect(pdf.status).toBe(200);
    expect(String(pdf.headers["content-type"])).toBe("application/pdf");
    // Drafts, other states, other templates, another record's photo: 404.
    for (const id of [draft, inReview, otherApproved]) {
      expect((await memberB.get(`${base}/${id}`)).status, id).toBe(404);
      expect((await memberB.get(`${base}/${id}/pdf`)).status, id).toBe(404);
    }
    expect((await memberB.get(`${base}/${draft}/attachments/${draftPhoto}`)).status).toBe(404);
    expect((await memberB.get(`${base}/${approved}/attachments/${draftPhoto}`)).status).toBe(404);
  });

  it("opens nothing else of the source project", async () => {
    const { A, B, C, memberB, outsider } = w;
    for (const url of [
      `/projects/${A}/forms`,
      `/projects/${A}/forms/${approved}`,
      `/projects/${A}/forms/${approved}/pdf`,
      `/projects/${A}/forms/${approved}/attachments/${photo}`,
      `/projects/${A}/form-templates`,
      `/projects/${A}/form-templates/${tpl}`,
      `/projects/${B}/forms/${approved}`,
    ])
      expect((await memberB.get(url)).status, url).toBe(404);
    expect((await memberB.patch(`/projects/${A}/forms/${approved}`, { values: {} })).status).toBe(404);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/dashboard`)).status).toBe(404);
    expect((await memberB.get(`/projects/${B}/bridges/${bridge}/files`)).status).toBe(404);
    expect((await memberB.get(`/projects/${C}/bridges/${bridge}/forms`)).status).toBe(404);
    expect((await outsider.get(`/projects/${B}/bridges/${bridge}/forms`)).status).toBe(404);
  });

  it("shows a newly approved record by itself", async () => {
    const { A, B, both, memberB } = w;
    expect((await both.post(`/projects/${A}/forms/${inReview}/review`, { outcome: "approved" })).body.status).toBe("closed");
    const ids = (await memberB.get(`/projects/${B}/bridges/${bridge}/forms`)).body.forms.map((f: { id: string }) => f.id);
    expect(ids.sort()).toEqual([approved, inReview].sort());
  });

  it("audits record views, PDFs and downloads in both projects", async () => {
    expect((await w.audits("form.viewed")).filter((r) => r.via === "bridge").map((r) => r.project).sort()).toEqual(["A", "B"]);
    expect((await w.audits("form.pdf")).filter((r) => r.via === "bridge").map((r) => r.project).sort()).toEqual(["A", "B"]);
    // The inline photo is covered by opening the record; the download is audited.
    expect((await w.audits("form.attachment_downloaded")).map((r) => `${r.project}:${r.via}`).sort()).toEqual(["A:bridge", "B:bridge"]);
  });

  it("stops when the maker loses admin rights and when revoked", async () => {
    const { B, memberB } = w;
    const url = `/projects/${B}/bridges/${bridge}/forms`;
    await w.setAdminOfA("both", false);
    expect((await memberB.get(url)).status).toBe(404);
    expect((await memberB.get(`${url}/${approved}/pdf`)).status).toBe(404);
    await w.setAdminOfA("both", true);
    expect((await memberB.get(url)).status).toBe(200);
    expect((await w.both.del(`/projects/${B}/bridges/${bridge}`)).status).toBe(200);
    expect((await memberB.get(url)).status).toBe(404);
    expect((await memberB.get(`${url}/${approved}/attachments/${photo}`)).status).toBe(404);
  });
});
