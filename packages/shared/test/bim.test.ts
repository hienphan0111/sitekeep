import { describe, expect, it } from "vitest";
import {
  BIM_KINDS, bimTemplate, menuKeyOfPath, validateBimPolicy, validateBimRules, type BimRule,
} from "../src/index.js";

describe("project BIM documents", () => {
  it("offers independent, editable drafts with no implicit enforcement", () => {
    expect(menuKeyOfPath("bep/:id/approve")).toBe("bep");
    for (const kind of BIM_KINDS) {
      const draft = bimTemplate(kind);
      expect(draft.id).toBeNull();
      expect(draft.sections.length).toBeGreaterThan(2);
      expect(draft.rules.length).toBe(0);
      expect(validateBimRules(draft.sections, draft.rules)).toBe(true);
      draft.sections[0]!.body = "edited";
      expect(bimTemplate(kind).sections[0]!.body).not.toBe("edited");
    }
  });

  const section = {id:"scope",title:"Phạm vi",body:"IFC"};
  const rule: BimRule = {sectionId:section.id,key:"allowedExtensions",stage:"upload",value:"ifc, RVT"};
  it("rejects ambiguous, dangling or inapplicable rules", () => {
    expect(validateBimRules([section], [rule])).toBe(true);
    expect(validateBimRules([section, section], [rule])).toBe(false);
    expect(validateBimRules([section], [rule, rule])).toBe(false);
    for (const change of [
      {stage:"cost"}, {sectionId:"absent"}, {value:"*"}, {value:"ifc,,rvt"}, {value:"pdf,PDF"},
      {key:"maxSizeMb",value:"0"}, {key:"ifcScore",stage:"review",value:"101"},
      {key:"revision",value:"no"}, {key:"reviewOnly",stage:"review",value:""},
    ] as Partial<BimRule>[]) expect(validateBimRules([section], [{...rule, ...change}])).toBe(false);
  });

  it("rejects disjoint extension lists across the active documents at the same checkpoint", () => {
    const doc = (value:string) => ({rules:[{...rule,value}]});
    expect(validateBimPolicy([doc("ifc,rvt"),doc("IFC,pdf"),doc("pdf,rvt")])).toBe(false);
    expect(validateBimPolicy([doc("ifc,rvt"),doc("IFC,pdf")])).toBe(true);
    expect(validateBimPolicy([doc("ifc"),{rules:[{...rule,stage:"published",value:"pdf"}]}])).toBe(true);
  });
});
