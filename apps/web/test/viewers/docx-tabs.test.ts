import { describe, expect, it } from "vitest";
import { fitTabSpacing } from "../../src/viewers/office/docx-tabs";

describe("docx tab that pushed a logo to the next line", () => {
  it("takes the widest spacing that keeps the line whole", () => {
    // The line fits from 3 pt down.
    expect(fitTabSpacing(16, (pt) => pt > 3)).toBe(3);
    expect(fitTabSpacing(4.5, (pt) => pt > 4)).toBe(4);
  });

  it("gives up on a real wrap: no width within 24 pt fits", () => {
    expect(fitTabSpacing(40, (pt) => pt > 10)).toBeNull();
    expect(fitTabSpacing(5, () => true)).toBeNull();
  });
});
