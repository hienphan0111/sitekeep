import { describe, expect, it } from "vitest";
import { geometryLevel, geometryShare, type IfcSummary } from "../src/index.js";

const summary = (source: IfcSummary["source"]): IfcSummary => ({ schema: "IFC4", projectName: null, elementCount: 100, byClass: {}, source });

describe("geometry share of converted models", () => {
  it("is quiet from 90 %, amber from 70 % and red below", () => {
    expect(geometryLevel(100)).toBe("ok");
    expect(geometryLevel(90)).toBe("ok");
    expect(geometryLevel(89)).toBe("warn");
    expect(geometryLevel(70)).toBe("warn");
    expect(geometryLevel(69)).toBe("bad");
  });

  it("counts exact over exact and approximate, without hidden elements, rounded down", () => {
    const s = geometryShare(summary({ format: "rvt", tool: "rvt-rs 0.25.0", geometry: { exact: 77, approximate: 23, hidden: 40, byReason: { box: 20, beam_section: 3 } } }));
    expect(s).toEqual({ percent: 77, level: "warn", exact: 77, approximate: 23, byReason: { box: 20, beam_section: 3 } });
    // 995 of 1000: 99 %, not "100".
    expect(geometryShare(summary({ format: "rvt", tool: "x", geometry: { exact: 995, approximate: 5, hidden: 0, byReason: { box: 5 } } }))?.percent).toBe(99);
  });

  it("shows nothing for IFC uploads, uncounted versions (the converter's box count alone) and empty counts", () => {
    expect(geometryShare(null)).toBeNull();
    expect(geometryShare(summary(undefined))).toBeNull();
    expect(geometryShare(summary({ format: "rvt", tool: "rvt-rs 0.25.0", approximated: 40 }))).toBeNull();
    expect(geometryShare(summary({ format: "rvt", tool: "x", geometry: { exact: 0, approximate: 0, hidden: 3, byReason: {} } }))).toBeNull();
  });
});
