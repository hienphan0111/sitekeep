import { describe, expect, it } from "vitest";
import { dossierType, summarize, matches } from "../../src/features/nni/register";

describe("NNI document control", () => {
  it("keeps cancelled, completed, pending and overdue distinct", () => {
    const rows = [
      {status:"running", overdue:true, myTurn:true}, {status:"running"},
      {status:"completed", overdue:true}, {status:"cancelled", myTurn:true},
    ] as const;
    expect(summarize(rows)).toEqual({ running:2, overdue:1, mine:1, completed:1, cancelled:1 });
    expect(summarize([]).running).toBe(0);
  });
  it("filters by official workflow type, not an arbitrary review title", () => {
    const row={templateName:"[IR] Nghiệm thu", name:"Đợt 2", status:"running", number:42, code:null} as const;
    expect(dossierType(row.templateName)).toBe("IR");
    expect(dossierType("Khác [RFI]")).toBe("");
    expect(matches(row,"IR","running","dot 2")).toBe(true);
    expect(matches(row,"MA","running","")).toBe(false);
    expect(matches(row,"","overdue","")).toBe(false);
  });
});
