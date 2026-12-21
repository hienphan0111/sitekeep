/**
 * Where SiteKeep's source code is published. AGPL-3.0 §13: everyone who uses SiteKeep over a network is
 * offered the source of the version they use (About page, GET /api/v1/app-info). The one place for the
 * address: the server, the web app and tools/third-party-notices.mjs read it from here.
 */
export const SOURCE_REPOSITORY_URL = "https://github.com/hienphan0111/sitekeep";

/** The trademark policy (TRADEMARKS.md in the public repository). */
export const TRADEMARK_POLICY_URL = `https://github.com/sitekeephq/sitekeep/blob/main/TRADEMARKS.md`;

/**
 * A release version ("1.0.0", "v1.0.0-rc2"), as opposed to a development build's label (a git describe
 * such as "v1.0.0-3-gabc1234-dirty", a commit, a date). Releases are tagged v<version>.
 */
export function isReleaseVersion(version: string | null | undefined): version is string {
  if (!version) return false;
  const v = version.trim().replace(/^v/, "");
  return /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+(-[0-9A-Za-z.]+)*)?$/.test(v) && !/-\d+-g[0-9a-f]{4,}/.test(v) && !/-dirty$/.test(v);
}

/** The source of this version: its release tag, or the Vietnamese fork branch for any other build. */
export function sourceCodeUrl(version: string | null | undefined): string {
  return isReleaseVersion(version) ? `${SOURCE_REPOSITORY_URL}/tree/v${version.trim().replace(/^v/, "")}` : `${SOURCE_REPOSITORY_URL}/tree/vi-iso19650`;
}

/** `git describe` of a build between releases: v1.0.1-12-g9a4c553, optionally -dirty. */
const GIT_DESCRIBE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)-(\d+)-g([0-9a-f]{4,40})(-dirty)?$/i;

/**
 * How a build names itself (About page, Administration → System Status, New Versions, feedback):
 *   a release (SITEKEEP_VERSION 1.0.1)                          → "1.0.1"
 *   a build between releases (git describe v1.0.1-12-g9a4c553)  → "1.0.1+9a4c553 (2026-12-09)": the latest release
 *                                                                  it follows, its commit and its build date
 *   any other label (a date, a branch)                           → the label, with the build date
 * null when the build carries no version (`npm run dev`, an image built without build arguments): the web app
 * then says "Development build", with the commit when one is known.
 */
export function buildLabel(build: { version: string | null | undefined; commit?: string | null; date?: string | null }): string | null {
  const version = build.version?.trim().replace(/^v(?=\d)/, "");
  if (!version) return null;
  if (isReleaseVersion(version)) return version;
  const day = build.date && /^\d{4}-\d{2}-\d{2}/.test(build.date) ? ` (${build.date.slice(0, 10)})` : "";
  const m = GIT_DESCRIBE.exec(version);
  if (!m) return `${version}${day}`;
  return `${m[1]}+${(m[3] ?? "").slice(0, 7).toLowerCase()}${m[4] ? ".dirty" : ""}${day}`;
}
