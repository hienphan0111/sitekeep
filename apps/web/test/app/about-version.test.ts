// The About page's and System Status' version line (features/about/version.ts).
import { describe, expect, it } from "vitest";
import { versionLine } from "../../src/features/about/version";

describe("version line (About, Administration → System Status)", () => {
  it("shows the server's label: a release or a build of main", () => {
    expect(versionLine({ version: "1.0.1", label: "1.0.1", commit: "e1bdbf4" })).toEqual({ kind: "build", label: "1.0.1" });
    expect(versionLine({ version: "1.0.1-160-g9a4c553", label: "1.0.1+9a4c553 (2026-12-09)", commit: "9a4c553" })).toEqual({
      kind: "build",
      label: "1.0.1+9a4c553 (2026-12-09)",
    });
  });

  it("is a development build only without a version, with the commit when known", () => {
    expect(versionLine({ version: null, label: null, commit: "9a4c553" })).toEqual({ kind: "development", commit: "9a4c553" });
    expect(versionLine({ version: null, label: null, commit: null })).toEqual({ kind: "development", commit: null });
    expect(versionLine({ version: null })).toEqual({ kind: "development", commit: null });
  });

  it("falls back to the release version of an older server (no label)", () => {
    expect(versionLine({ version: "1.0.0" })).toEqual({ kind: "build", label: "1.0.0" });
  });
});
