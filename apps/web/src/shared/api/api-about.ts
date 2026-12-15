import { get } from "./client";

/** GET /api/v1/app-info (public): what this installation runs and where its source is (AGPL-3.0 §13). */
export interface AppInfoDto {
  product: string;
  edition: string;
  modules: string[];
  /** SITEKEEP_VERSION as built: a release ("1.0.1"), a git describe for a build of main; null without one. */
  version: string | null;
  /** What to show (features/about/version.ts); null for a build without a version. Older servers omit it. */
  label?: string | null;
  /** The build's commit (short) and day (YYYY-MM-DD) when known. Older servers omit them. */
  commit?: string | null;
  buildDate?: string | null;
  sourceUrl: string;
}

export const aboutApi = {
  appInfo: () => get<AppInfoDto>("/app-info"),
  /** THIRD_PARTY_NOTICES.md as text. */
  notices: () => get<string>("/legal/notices"),
};
