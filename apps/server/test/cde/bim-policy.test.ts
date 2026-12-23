import { describe, expect, it } from "vitest";
import type { BimDocumentDto, BimRule } from "@sitekeep/shared";
import { assertBimCondition, assertBimFile, bimFileProblems, bimMinimum, bimScoreProblem } from "../../src/cde/bim-policy.js";

function policy(key:BimRule["key"], stage:BimRule["stage"], value="") {
  return { projectId:"p1", version:3, kind:"BEP", status:"approved", sections:[{id:"s1", title:"Project", body:"IFC"}],
    rules:[{ sectionId:"s1", key, stage, value }] } as BimDocumentDto;
}
const model = { name:"A.IFC", revisionCode:"P01", suitabilityCode:"S0", documentCode:"A", size:1024*1024 };

describe("BIM enforcement", () => {
  it("keeps projects with no applicable requirements unchanged", () => {
    expect(bimFileProblems([], "upload", model, "vi")).toEqual([]);
    expect(bimFileProblems([policy("reviewOnly","published")],"shared",model,"vi")).toEqual([]);
    assertBimFile([policy("reviewOnly","published")],"published",{...model,viaReview:true});
    expect(()=>assertBimFile([policy("reviewOnly","published")],"published",model)).toThrow();
  });
  it("checks the final extension and exact size, matching each rule to the approved clause", () => {
    const rules=[policy("allowedExtensions","upload","ifc, .RVT"),policy("maxSizeMb","upload","1")];
    assertBimFile(rules,"upload",model);
    expect(bimFileProblems(rules,"upload",{...model,name:"A.IFC.exe",size:model.size+1},"vi")).toHaveLength(2);
    expect(()=>assertBimFile(rules,"upload",{...model,name:"ifc"})).toThrow(expect.objectContaining({
      code:"bim_policy", details:{bim:{kind:"BEP",sectionId:"s1",version:3,projectId:"p1"}},
    }));
  });
  it("checks each code on the exact version and reports the source in the user's language", () => {
    const rules=[policy("documentCode","review"),policy("revision","review"),policy("suitability","review")];
    const issues=bimFileProblems(rules,"review",{name:"A.ifc",revisionCode:" "},"vi");
    expect(issues).toHaveLength(3);
    expect(issues[0]).toContain("BEP");
    expect(issues[0]).toContain("mã hồ sơ");
    assertBimFile(rules,"review",model);
  });
  it("intersects IFC minima without weakening the project's existing limits", () => {
    const rules=[policy("ifcScore","review","80"),policy("ifcScore","review","92")];
    expect(bimMinimum(rules, 95)).toBe(95);
    expect(bimMinimum(rules, 70)).toBe(92);
    expect(bimScoreProblem(rules,90,"vi")).toContain("92");
    expect(bimScoreProblem(rules,92,"vi")).toBeNull();
  });
  it.each([["linkedTasks","timeline"],["pricedLines","cost"],["independentApproval","approval"],["noOpenReviews","closeout"]] as const)(
    "enforces %s only when configured", (key,stage) => {
      assertBimCondition([],key,false);
      assertBimCondition([policy(key,stage)],key,true);
      expect(()=>assertBimCondition([policy(key,stage)],key,false)).toThrow(expect.objectContaining({code:"bim_policy"}));
    });
});
