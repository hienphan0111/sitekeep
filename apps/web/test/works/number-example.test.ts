/** Live QA #315: a type's numbering example is filled like a real number, never with raw token names. */
import { describe, expect, it } from "vitest";
import { numberExample } from "../../src/features/works/new-record";

const now = new Date(2026, 11, 1);

describe("numberExample", () => {
  it("fills project, sender, recipient, date and counter", () => {
    expect(numberExample({ key: "yazi", numberingPattern: "{Proje}-{Gönderen}-{Alıcı}-{YYYY}-{0000}" }, "PKF", now)).toBe("PKF-ABC-XYZ-2026-0001");
    expect(numberExample({ key: "yazi", numberingPattern: "{Project}-{Type}-{YY}{MM}-{000}" }, "PKF", now)).toBe("PKF-YAZI-2612-001");
  });

  it("uses a list field's first option code and X for a field without a value", () => {
    const fields = [
      { key: "bolum", label: "Bölüm", type: "list" as const, options: ["MOS - Malzeme Onay", "NUM - Numune"] },
      { key: "disiplin", label: "Disiplin", type: "text" as const },
    ];
    const out = numberExample({ key: "submittal", numberingPattern: "{Bölüm}-{00} {Disiplin} {Konu}", fields }, "PKF", now);
    expect(out).toBe("MOS-01 X X");
    expect(out).not.toMatch(/[{}]/);
  });
});
