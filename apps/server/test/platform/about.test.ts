import { describe, expect, it } from "vitest";
import { buildLabel, isReleaseVersion, sourceCodeUrl, SOURCE_REPOSITORY_URL } from "@sitekeep/shared";
import { appVersion, buildDate, buildInfo, noticesPath, sourceInfo, versionLabel } from "../../src/app/about.js";
import { isNewerRelease } from "../../src/updates/semver.js";

describe("version and source link (About page, AGPL-3.0 §13)", () => {
  it("links a release to its tag and any other build to the repository", () => {
    expect(SOURCE_REPOSITORY_URL).toBe("https://github.com/hienphan0111/sitekeep");
    expect(sourceInfo("1.0.0")).toEqual({ version: "1.0.0", sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/v1.0.0` });
    expect(sourceInfo("v1.0.0-rc2")).toEqual({ version: "1.0.0-rc2", sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/v1.0.0-rc2` });
    expect(sourceInfo(undefined)).toEqual({ version: null, sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/vi-iso19650` });
    expect(sourceInfo("  ")).toEqual({ version: null, sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/vi-iso19650` });
    // Development builds (git describe, a commit, a date) keep their label but link to the main page.
    expect(sourceInfo("v1.0.0-3-gabc1234-dirty")).toEqual({ version: "1.0.0-3-gabc1234-dirty", sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/vi-iso19650` });
    expect(sourceCodeUrl("abc1234")).toBe(`${SOURCE_REPOSITORY_URL}/tree/vi-iso19650`);
    expect(sourceCodeUrl("20261115")).toBe(`${SOURCE_REPOSITORY_URL}/tree/vi-iso19650`);
  });

  it("knows release versions", () => {
    expect(["1.0.0", "v2.10.3", "1.0.0-rc.1", "0.0.9-test"].filter(isReleaseVersion)).toHaveLength(4);
    expect(["", null, undefined, "1.0", "1.0.0-4-g1a2b3c4", "1.0.0-dirty", "main"].filter(isReleaseVersion)).toEqual([]);
    expect(appVersion("v1.2.3")).toBe("1.2.3");
  });

  it("names the build: a release, a build of main (deploy.sh git describe), or none (npm run dev)", () => {
    // Release image (release workflow, release.sh, build-bundle.sh --version, deploy.sh on a tag).
    expect(versionLabel({ SITEKEEP_VERSION: "1.0.1", SITEKEEP_SOURCE_COMMIT: "e1bdbf448209021643fa950a1e22bce5a084d896", SITEKEEP_BUILD_DATE: "2026-11-23T00:40:05Z" })).toBe("1.0.1");
    expect(versionLabel({ SITEKEEP_VERSION: "v1.0.0-rc1" })).toBe("1.0.0-rc1");
    // deploy/deploy.sh on main: the latest release, the commit and the build day.
    const main = { SITEKEEP_VERSION: "v1.0.1-160-g9a4c553", SITEKEEP_SOURCE_COMMIT: "9a4c553", SITEKEEP_BUILD_DATE: "2026-12-09T10:11:12Z" };
    expect(versionLabel(main)).toBe("1.0.1+9a4c553 (2026-12-09)");
    expect(buildInfo(main)).toEqual({
      version: "1.0.1-160-g9a4c553",
      label: "1.0.1+9a4c553 (2026-12-09)",
      commit: "9a4c553",
      buildDate: "2026-12-09",
      sourceUrl: `${SOURCE_REPOSITORY_URL}/tree/vi-iso19650`,
    });
    // ...which never claims an update and links to the repository, not a tag.
    expect(isNewerRelease("1.0.2", appVersion(main.SITEKEEP_VERSION))).toBe(false);
    expect(versionLabel({ SITEKEEP_VERSION: "v1.0.1-3-gabcdef1234" })).toBe("1.0.1+abcdef1");
    expect(versionLabel({ SITEKEEP_VERSION: "v1.0.0-rc1-2-gabc1234-dirty", SITEKEEP_BUILD_DATE: "2026-11-10" })).toBe("1.0.0-rc1+abc1234.dirty (2026-11-10)");
    // Any other label (build-bundle.sh without a tag: a commit or a date) keeps its text.
    expect(versionLabel({ SITEKEEP_VERSION: "20261115", SITEKEEP_BUILD_DATE: "2026-11-15T00:00:00Z" })).toBe("20261115 (2026-11-15)");
    // No version (npm run dev, an image built without arguments, deploys before this change): no label.
    expect(versionLabel({})).toBeNull();
    expect(buildInfo({ SITEKEEP_SOURCE_COMMIT: "9a4c553" })).toMatchObject({ version: null, label: null, commit: "9a4c553", buildDate: null });
    expect(buildLabel({ version: "  " })).toBeNull();
  });

  it("reads the build date as a day", () => {
    expect(buildDate("2026-12-09T10:11:12Z")).toBe("2026-12-09");
    expect(buildDate("2026-12-09")).toBe("2026-12-09");
    expect(buildDate("")).toBeNull();
    expect(buildDate("yesterday")).toBeNull();
    expect(buildDate(undefined)).toBeNull();
  });

  it("finds THIRD_PARTY_NOTICES.md at the repository root in development", () => {
    expect(noticesPath()).toMatch(/THIRD_PARTY_NOTICES\.md$/);
    expect(noticesPath("/nonexistent/notices.md")).toBeNull();
  });
});
