/** "Geometri %77 tam" of converted models (documents/components/ModelGeometryBadge.tsx): what its tooltip says. */
import { describe, expect, it } from "vitest";
import { geometryShare, type IfcSummary } from "@sitekeep/shared";
import { i18n } from "../../src/i18n";
import { geometryExplanation } from "../../src/features/documents/components/ModelGeometryBadge";

const share = (exact: number, approximate: number, byReason: Record<string, number>) =>
  geometryShare({ schema: "IFC4", projectName: null, elementCount: exact + approximate, byClass: {}, source: { format: "rvt", tool: "rvt-rs 0.25.0", geometry: { exact, approximate, hidden: 0, byReason } } } as IfcSummary)!;

describe("geometry badge of converted models", () => {
  it("explains what approximate means, with the reasons, and how to get the exact shape", () => {
    const tr = i18n.getFixedT("tr", "documents") as unknown as (k: string, o?: Record<string, unknown>) => string;
    const s = share(77, 23, { box: 20, beam_section: 3 });
    expect(tr("geometry.badge", { percent: s.percent })).toBe("Geometri %77 tam");
    const withAutodesk = geometryExplanation(s, tr, true);
    expect(withAutodesk).toContain("23 eleman (%23) yaklaşık çizildi");
    expect(withAutodesk).toContain("(kayıt kutusu 20, dikdörtgen kiriş kesiti 3)");
    expect(withAutodesk).toContain("Autodesk sekmesinde açın");
    expect(withAutodesk).toContain("Revit'ten IFC dışa aktarıp yükleyin");
    // Without the Autodesk Viewer module only the IFC export is offered.
    expect(geometryExplanation(s, tr, false)).not.toContain("Autodesk");
    // A reason code the core does not know reads as "other".
    expect(geometryExplanation(share(5, 1, { something_new: 1 }), tr, false)).toContain("(diğer 1)");
    expect(geometryExplanation(share(10, 0, {}), tr, false)).toBe("Tüm elemanlar kendi şekilleriyle çizildi.");
  });

  it("speaks English too", () => {
    const en = i18n.getFixedT("en", "documents") as unknown as (k: string, o?: Record<string, unknown>) => string;
    const s = share(65, 35, { box: 30, wall_extent: 5 });
    expect(en("geometry.badge", { percent: s.percent })).toBe("Geometry 65% exact");
    expect(s.level).toBe("bad");
    expect(geometryExplanation(s, en, false)).toContain("35 elements (35%) are drawn approximately");
    expect(geometryExplanation(s, en, false)).toContain("bounding box 30, wall whose ends or base were not read 5");
  });
});
