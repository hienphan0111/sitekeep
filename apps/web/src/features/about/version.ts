/**
 * The version line of the About page and Administration → System Status (#206: one presentation), from
 * GET /api/v1/app-info, /admin/status or /admin/updates. The server names the build (`label`, @sitekeep/shared
 * buildLabel): "1.0.1" for a release, "1.0.1+9a4c553 (2026-12-09)" for a build of main. Only a build without a
 * version (`npm run dev`) is a "Development build", with its commit when known. Older servers send no label:
 * their release `version` is shown.
 */
export type VersionLine = { kind: "build"; label: string } | { kind: "development"; commit: string | null };

export function versionLine(info: { version: string | null; label?: string | null; commit?: string | null }): VersionLine {
  const label = info.label ?? info.version;
  return label ? { kind: "build", label } : { kind: "development", commit: info.commit ?? null };
}
