/**
 * Field's part of the full project export (sitekeep docs/features/PROJECT_EXPORT.md → Field): templates
 * with their versions, every form with its values, attachments (bytes), approval history and PDF, a CSV
 * per template, all under modules/field/ and in SHA256SUMS; a project administrator's export keeps a form's
 * reference to a file in a task team's WIP without a path, a system administrator's names it.
 * Core-side test: copy to sitekeep apps/server/test/modules/field/ when this version is pinned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PEOPLE, exportZip, install, teamProject, type Install } from "../../helpers/project-export.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let A: Install;
let P: Awaited<ReturnType<typeof teamProject>>;
let tplId: string;
let formA: { id: string; number: string };
let formB: { id: string; number: string };

beforeAll(async () => {
  A = await install(PEOPLE);
  P = await teamProject(A, "FLD");
});
afterAll(() => A.close());

const schema = {
  sections: [
    {
      title: "Checks",
      items: [
        { id: "clean", type: "yes_no", label: "Formwork clean", required: true },
        { id: "cover", type: "number", label: "Cover", unit: "mm" },
        { id: "photo", type: "photo", label: "Photos", maxPhotos: 3 },
        { id: "drawing", type: "file", label: "Drawing" },
        { id: "sign", type: "signature", label: "Checked by", required: true },
      ],
    },
  ],
};

describe("Field in the project export", () => {
  it("sets up a template with an approval flow and two forms", async () => {
    const pid = P.pid;
    const [pelin] = (await P.admin.get(`/projects/${pid}/members`)).body.filter((m: any) => m.email === "pelin@7d.test");
    const wf = await P.admin.post(`/projects/${pid}/workflow-templates`, {
      kind: "form",
      name: "Site check",
      steps: [{ name: "Engineer check", assignees: [{ type: "user", id: pelin.userId }], rule: "any", days: 2, outcomes: ["approved", "rejected"] }],
    });
    expect(wf.status, JSON.stringify(wf.body)).toBe(200);
    const t = await P.admin.post(`/projects/${pid}/form-templates`, { code: "FWK", name: "Formwork check", numberPattern: "{KOD}-{000}", schema, workflowTemplateId: wf.body.id });
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    tplId = t.body.id;

    // Form A: Murat (in the task team) points at the team's WIP file, adds a photo and a signature, submits; Pelin approves.
    const a = (await P.murat.post(`/projects/${pid}/forms`, { templateId: tplId, formDate: "2026-11-02" })).body;
    const photo = await P.murat.upload(`/projects/${pid}/forms/${a.id}/attachments`, { itemId: "photo" }, { name: "site; west.png", data: PNG });
    const sign = await P.murat.upload(`/projects/${pid}/forms/${a.id}/attachments`, { itemId: "sign" }, { name: "sign.png", data: PNG });
    expect(photo.status, JSON.stringify(photo.body)).toBe(200);
    let r = await P.murat.post(`/projects/${pid}/forms/${a.id}/submit`, { values: { clean: "yes", cover: 35, photo: [photo.body.id], drawing: P.secret.versionId, sign: sign.body.id } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    r = await P.pelin.post(`/projects/${pid}/forms/${a.id}/review`, { outcome: "approved", comment: "OK" });
    expect(r.body).toMatchObject({ status: "closed" });
    formA = { id: a.id, number: a.number };

    // Form B: Pelin's draft pointing at the published file.
    const created = await P.pelin.post(`/projects/${pid}/forms`, { templateId: tplId, formDate: "2026-11-03", values: { clean: "no", drawing: P.shared.versionId } });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const b = created.body;
    formB = { id: b.id, number: b.number };
    expect(formB.number).toBe("FWK-002");
  });

  it("previews the forms and their attachments", async () => {
    const state = (await P.pelin.get(`/projects/${P.pid}/exports`)).body;
    expect(state.estimate.modules).toEqual(expect.arrayContaining([expect.objectContaining({ id: "field", items: 3, bytes: PNG.length * 2, counts: { templates: 1, forms: 2, attachments: 2 } })]));
  });

  it("writes templates, forms, attachments, approval history, PDFs and a CSV per template", async () => {
    const x = await exportZip(A, P.pelin, P.pid);
    const m = x.manifest.modules!.find((e) => e.id === "field")!;
    expect(m).toMatchObject({ schema: "sitekeep.field-export/1", status: "ok", folder: "modules/field/", index: "modules/field/index.json", counts: { templates: 1, forms: 2, attachments: 2, pdfSources: 0 } });
    expect(x.names).toEqual(
      expect.arrayContaining([
        "modules/field/index.json",
        "modules/field/README.txt",
        "modules/field/templates/FWK/template.json",
        "modules/field/templates/FWK/forms.csv",
        "modules/field/forms/FWK-001/form.json",
        "modules/field/forms/FWK-001/form.pdf",
        "modules/field/forms/FWK-002/form.json",
        "modules/field/weather.json",
      ]),
    );

    const index = await x.json("modules/field/index.json");
    expect(index).toMatchObject({ schema: "sitekeep.field-export/1", scope: "visible", counts: { templates: 1, forms: 2 } });
    expect(index.forms.map((f: any) => f.folder)).toEqual(["modules/field/forms/FWK-001", "modules/field/forms/FWK-002"]);

    const tpl = await x.json("modules/field/templates/FWK/template.json");
    expect(tpl).toMatchObject({ code: "FWK", name: "Formwork check", numberPattern: "{KOD}-{000}", workflow: { name: "Site check" } });
    expect(tpl.versions).toHaveLength(1);
    expect(tpl.versions[0].schema.sections[0].items.map((i: any) => i.id)).toEqual(["clean", "cover", "photo", "drawing", "sign"]);

    const a = await x.json(`modules/field/forms/FWK-001/form.json`);
    expect(a).toMatchObject({ number: "FWK-001", status: "closed", formDate: "2026-11-02", values: { clean: "yes", cover: 35 }, createdBy: { email: "murat@7d.test" }, template: { code: "FWK", version: 1 } });
    expect(a.attachments).toHaveLength(2);
    for (const att of a.attachments) expect(await x.bytes(att.path)).toEqual(PNG);
    expect(a.attachments.find((t: any) => t.kind === "photo").path).toMatch(/^modules\/field\/forms\/FWK-001\/attachments\/001-photo-site; west\.png$/);
    // The team's WIP file is not in Pelin's package: the reference keeps its id without a path.
    expect(a.fileReferences).toEqual([{ itemId: "drawing", label: "Drawing", versionId: P.secret.versionId, path: null }]);
    expect(a.workflow).toMatchObject({ name: "Site check", status: "completed" });
    expect(a.workflow.actions).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "submit", outcome: "approved", comment: "OK", by: expect.objectContaining({ email: "pelin@7d.test" }) })]));
    const b = await x.json(`modules/field/forms/FWK-002/form.json`);
    expect(b.fileReferences[0].path).toMatch(/^files\/.*DOC-P\.txt$/);
    expect(x.names).toContain(b.fileReferences[0].path);
    expect((await x.bytes("modules/field/forms/FWK-001/form.pdf")).subarray(0, 5).toString()).toBe("%PDF-");

    const csv = (await x.text("modules/field/templates/FWK/forms.csv")).split("\r\n").filter(Boolean);
    expect(csv).toHaveLength(3);
    expect(csv[0]).toContain("Formwork clean");
    expect(csv[1]).toContain("FWK-001");
    expect(csv[1]).toContain("modules/field/forms/FWK-001/attachments/001-photo-site; west.png".replace(/.*/, (s) => `"${s}"`));
    expect(csv[2]).toContain("FWK-002");
    expect(csv[2]).toMatch(/files\/.*DOC-P\.txt/);
  });

  it("names the file of a team's WIP in a system administrator's export", async () => {
    const x = await exportZip(A, P.admin, P.pid);
    const a = await x.json(`modules/field/forms/FWK-001/form.json`);
    expect(a.fileReferences[0].path).toMatch(/TEAM-SECRET\.txt$/);
    expect((await x.json("modules/field/index.json")).scope).toBe("full");
  });
});
