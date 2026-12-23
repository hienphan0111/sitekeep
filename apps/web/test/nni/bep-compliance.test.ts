import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BimComplianceRow } from "@sitekeep/shared";
import { setLanguage } from "../../src/i18n";
import { ComplianceReport, complianceView } from "../../src/features/bep/BepCompliance";

const base: BimComplianceRow = {
  kind: "BEP", version: 2, sectionId: "quality", sectionNumber: 6, stage: "review",
  key: "ifcScore", value: "90", status: "fail", passed: 10, failed: 2, unknown: 3,
  samples: ["<script>alert(0)</script>.ifc V2", "B.ifc V1"],
};
const neutral = { ...base, passed: 0, failed: 0, unknown: 0, value: "", samples: [] };
const rows: BimComplianceRow[] = [
  { ...neutral, status: "empty", stage: "cost", key: "pricedLines" },
  { ...neutral, status: "event", stage: "approval", key: "independentApproval" },
  { ...neutral, status: "pass", stage: "upload", key: "revision", passed: 125 },
  { ...neutral, status: "unknown", stage: "published", key: "reviewOnly", unknown: 1, samples: ["C.pdf V1"] },
  base,
];

function render(data: BimComplianceRow[]) {
  return renderToStaticMarkup(createElement(ComplianceReport, {
    report: { projectId: "test", checkedAt: "2026-11-11T03:20:00.000Z", rows: data }, open: () => {},
  }));
}

describe("BEP compliance snapshot", () => {
  it("counts rules by outcome, keeps unmeasured distinct, and prioritises failures without changing inputs", () => {
    const { visible, counts } = complianceView(rows, "", "all");
    expect(visible.map(r => r.status)).toEqual(["fail", "unknown", "pass", "empty", "event"]);
    expect(counts).toEqual({ all: 5, pass: 1, fail: 1, unknown: 1, empty: 1, event: 1 });
    expect(rows[0]!.status).toBe("empty");
  });

  it("scopes totals to the selected stage, then applies a status filter", () => {
    const data: BimComplianceRow[] = [...rows, { ...neutral, key: "revision", status: "pass", passed: 1 }];
    const { visible, counts } = complianceView(data, "review", "fail");
    expect(counts).toMatchObject({ all: 2, pass: 1, fail: 1, unknown: 0 });
    expect(visible).toEqual([base]);
    expect(complianceView(data, "review", "event").visible).toEqual([]);
  });

  it("renders clause links, evidence gaps and examples as text in Vietnamese", async () => {
    await setLanguage("vi");
    try {
      const html = render(rows);
      expect(html).toContain("Theo dõi tuân thủ");
      expect(html).toContain("Thiếu bằng chứng");
      expect(html).toContain("Chưa có dữ liệu");
      expect(html).toContain("Khi thao tác");
      expect(html).toContain("V2 · §6");
      expect(html).toContain("3 thiếu bằng chứng");
      expect(html).toContain("&lt;script&gt;");
      expect(html).not.toContain("<script>");
      expect(html).toContain("C.pdf V1");
      expect(html).toMatch(/datetime="2026-11-11T03:20:00.000Z"/i);
    } finally { await setLanguage("tr"); }
  });

  it("explains the absence of approved rules and never reports a percentage for empty checks", async () => {
    await setLanguage("vi");
    try {
      const html = render([]);
      expect(html).toContain("Chưa có quy tắc tự động đang áp dụng.");
      expect(html).not.toContain("100%");
      expect(html).not.toContain('aria-pressed=');
    } finally { await setLanguage("tr"); }
  });
});
