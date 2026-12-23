import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguage } from "../../src/i18n";
import { ActiveRules, DocumentText } from "../../src/features/bep/BepReader";
import { bimTemplate } from "@sitekeep/shared";
import { describe, expect, it } from "vitest";
import type { BimDocumentDto, BimDraftInput, BimRule } from "@sitekeep/shared";
import { conflictsWithActive, hasTemplateText, permittedStages, nextRule, draftOf, issuesOf, registerFor, reorderSection, removeSection, reviewAllowed } from "../../src/features/bep/documents";
import { clauseLink } from "../../src/shared/lib/bim-clause";

const projectId = "60d7d7a4-ad1b-4914-95d0-56a8fa33ff04";
const rule: BimRule = { sectionId: "check", key: "ifcScore", value: "70", stage: "review" };
const content: BimDraftInput = {
  id: "D1", revision: 2, kind: "BEP", title: "BIM",
  sections: [{ id: "a", title: "A", body: "A1" }, { id: "check", title: "B", body: "B1" }], rules: [rule],
};
function doc(version: number, status: BimDocumentDto["status"]): BimDocumentDto {
  return { ...content, id: "D" + version, version, projectId, status, authorId: "A", authorName: "An",
    updatedAt: "2026-12-27T05:00:00Z", submittedAt: null, submittedBy: null, decidedAt: null,
    decidedBy: null, decisionName: null, comment: "", canEdit: false, canApprove: false, canReject: false };
}

describe("project BIM handbook", () => {
  it("keeps the template reminder while any unedited guidance remains", () => {
    const original = bimTemplate("BEP");
    const edited = { ...original, sections: original.sections.map(s => ({ ...s, body: "Specific project text" })) };
    expect(hasTemplateText(edited)).toBe(false);
    expect(hasTemplateText({ ...edited, sections: [original.sections[0], ...edited.sections.slice(1)] })).toBe(true);
  });

  it("renders untrusted clause text as text and lists rules from approved revisions only", async () => {
    await setLanguage("vi");
    try {
      const draft = { ...doc(2, "draft"), rules: [{ ...rule, value: "91" }] };
      const active = doc(1, "approved");
      const summary = renderToStaticMarkup(createElement(ActiveRules, { documents: [draft, active], open: () => {} }));
      expect(summary).toContain("Điểm chất lượng IFC tối thiểu");
      expect(summary).toContain("V1 · 2 B");
      expect(summary).toContain("<b>70</b>");
      expect(summary).not.toContain("91");
      const text = renderToStaticMarkup(createElement(DocumentText, {
        content: { ...content, sections: [{ ...content.sections[1], body: "<script>alert(1)</script>" }] },
        focus: "check", jump: () => {},
      }));
      expect(text).toContain('id="bep-check"');
      expect(text).toContain('class="bep-clause cited"');
      expect(text).toContain("&lt;script&gt;");
      expect(text).not.toContain("<script>");
    } finally { await setLanguage("tr"); }
  });

  it("prefers the approved document, preserves access to a pending one and never silently substitutes a missing revision", () => {
    const docs = [doc(1, "superseded"), doc(3, "review"), doc(2, "approved"), { ...doc(4, "approved"), kind: "EIR" as const }];
    const result = registerFor(docs, "BEP", null);
    expect(result.selected?.version).toBe(2);
    expect(result.open?.version).toBe(3);
    expect(result.versions.map(d => d.version)).toEqual([3, 2, 1]);
    expect(registerFor(docs, "BEP", "1").selected?.status).toBe("superseded");
    expect(registerFor(docs, "BEP", "4").selected).toBeUndefined();
    expect(registerFor([doc(1, "draft")], "BEP", null).selected?.version).toBe(1);
  });

  it("starts a separate revision without copying review metadata or mutating the current content", () => {
    const source = doc(4, "approved");
    const copy = draftOf(source, true);
    expect(copy).toEqual({ ...content, id: null, revision: 0 });
    expect(draftOf(doc(1, "draft"), false)).toEqual(content);
    copy.sections[0].body = "new";
    copy.rules[0].value = "80";
    expect(source.sections[0].body).toBe("A1");
    expect(source.rules[0].value).toBe("70");
  });

  it("keeps clause identities on reorder and prevents deleting a linked or last clause", () => {
    const ordered = reorderSection(content, 0, 1);
    expect(ordered.sections[0].id).toBe(rule.sectionId);
    expect(content.sections[0].id).toBe("a");
    expect(removeSection(ordered, "check")).toEqual(ordered);
    const rest = removeSection(ordered, "a");
    expect(rest.sections.map(s => s.id)).toEqual(["check"]);
    expect(removeSection({ ...rest, rules: [] }, "check").sections).toHaveLength(1);
  });

  it("allows incomplete text in drafts, blocks empty submissions and invalid or dangling rules", () => {
    const empty = { ...content, sections: [{ ...content.sections[0], body: " " }, content.sections[1]] };
    expect(issuesOf(content, true)).toBeNull();
    expect(issuesOf(empty, false)).toBeNull();
    expect(issuesOf(empty, true)).toBe("invalidSection");
    expect(issuesOf({ ...content, rules: [{ ...rule, sectionId: "missing" }] }, false)).toBe("invalidRules");
    expect(issuesOf({ ...content, rules: [{ ...rule, value: "101" }] }, true)).toBe("invalidRules");
    expect(issuesOf({ ...content, title: " ".repeat(12) }, false)).toBe("invalidTitle");
    expect(issuesOf({ ...content, sections: [] }, false)).toBe("invalidSection");
  });

  it("requires a reason on rejection and obeys server permissions", () => {
    const pending = { ...doc(1, "review"), canReject: true };
    expect(reviewAllowed(pending, "reject", "  ")).toBe(false);
    expect(reviewAllowed(pending, "reject", "fix")).toBe(true);
    expect(reviewAllowed(pending, "approve", "")).toBe(false);
    expect(reviewAllowed({ ...pending, canApprove: true }, "approve", "")).toBe(true);
    expect(reviewAllowed({ ...pending, canApprove: true }, "approve", "x".repeat(1001))).toBe(false);
    expect(reviewAllowed({ ...pending, canEdit: true }, "submit", "")).toBe(false);
    expect(reviewAllowed({ ...doc(1, "draft"), canEdit: true }, "submit", "")).toBe(true);
  });

  it("only links to an exact local, validated clause in the current project", () => {
    const ref = { kind: "BEP", version: 2, projectId, sectionId: "a-2" };
    expect(clauseLink(projectId, ref)).toBe("/projects/" + projectId + "/bep?kind=BEP&version=2&section=a-2");
    for (const bad of [null, {}, { ...ref, kind: "x" }, { ...ref, version: 0 }, { ...ref, sectionId: "../a" },
      { ...ref, projectId: "other" }, { ...ref, version: "2" }]) expect(clauseLink(projectId, bad)).toBeNull();
  });
});

it("offers only allowed and unused rule-stage combinations", () => {
  expect(permittedStages("ifcScore", [])).toEqual(["review"]);
  expect(nextRule("check", [rule], "ifcScore")).toBeUndefined();
  expect(nextRule("a", [rule], "linkedTasks", "upload")).toEqual({
    sectionId: "a", stage: "timeline", key: "linkedTasks", value: "",
  });
});

it("intersects formats only against approved documents of other kinds", () => {
  const allowed = (value: string) => ({ ...rule, stage: "upload" as const, key: "allowedExtensions" as const, value });
  const draft = { ...content, rules: [allowed("ifc,rvt")] };
  const current = { ...doc(1, "approved"), rules: [allowed("pdf")] };
  expect(conflictsWithActive(draft, [current, { ...current, kind: "EIR", status: "review" }])).toBe(false);
  expect(conflictsWithActive(draft, [{ ...current, kind: "EIR" }])).toBe(true);
  expect(conflictsWithActive(draft, [{ ...current, kind: "EIR", rules: [allowed("pdf,ifc")] }])).toBe(false);
});
