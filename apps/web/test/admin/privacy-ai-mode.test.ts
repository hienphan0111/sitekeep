import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { PrivacyAiModeControl } from "../../src/features/admin/pages/AdminPrivacy";

describe("Privacy Centre AI control", () => {
  it("shows the stored mode, installation scope and blocked connections before changes", async () => {
    await setLanguage("vi");
    try {
      const html = renderToStaticMarkup(createElement(PrivacyAiModeControl, {
        storedMode: "allow_external", killSwitch: true, onSaved: () => {},
      }));
      expect(html).toContain("Chế độ AI toàn hệ thống");
      expect(html).toContain('value="allow_external" selected');
      expect(html).toContain("Chỉ dùng AI nội bộ");
      expect(html).toContain("đang chặn kết nối bên ngoài");
      expect(html).toContain("từng dự án");
      expect(html).toMatch(/<button[^>]*disabled/);
    } finally { await setLanguage("tr"); }
  });
});
