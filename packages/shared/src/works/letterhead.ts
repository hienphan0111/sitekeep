/**
 * Project letterhead for official letters (docs/features/CORRESPONDENCE.md "Letterhead"): up to two
 * logos (left and right), a title between them and footer lines (address, tax office …), printed on
 * every page of the outgoing letter PDF. Kept in the project settings (`settings.letterhead`).
 */

/** A logo as a data URL: PNG or JPEG, base64. */
export type LetterheadLogo = string;

export interface ProjectLetterhead {
  /** Print the letterhead on the project's letters. */
  enabled: boolean;
  logoLeft: LetterheadLogo | null;
  logoRight: LetterheadLogo | null;
  /** Centred between the logos, e.g. the joint venture's name. */
  title: string;
  /** Small centred lines at the bottom of every page (address, tax office …). */
  footerLines: string[];
}

export const LETTERHEAD_DEFAULTS: ProjectLetterhead = { enabled: false, logoLeft: null, logoRight: null, title: "", footerLines: [] };

/** A decoded logo may be at most this large (bytes). */
export const LETTERHEAD_LOGO_MAX_BYTES = 600 * 1024;
export const LETTERHEAD_TITLE_MAX = 200;
export const LETTERHEAD_FOOTER_MAX_LINES = 4;
export const LETTERHEAD_FOOTER_LINE_MAX = 200;

const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

/** The image type and bytes of a logo data URL, or null when it is not a PNG / JPEG data URL. */
export function letterheadLogoBytes(dataUrl: string): { type: "png" | "jpeg"; base64: string } | null {
  const m = DATA_URL.exec(dataUrl);
  return m ? { type: m[1] as "png" | "jpeg", base64: m[2]! } : null;
}

/** Stored (possibly partial) letterhead → complete letterhead. */
export function normalizeLetterhead(stored: Partial<ProjectLetterhead> | null | undefined): ProjectLetterhead {
  const logo = (v: unknown) => (typeof v === "string" && letterheadLogoBytes(v) ? v : null);
  return {
    enabled: stored?.enabled === true,
    logoLeft: logo(stored?.logoLeft),
    logoRight: logo(stored?.logoRight),
    title: typeof stored?.title === "string" ? stored.title.slice(0, LETTERHEAD_TITLE_MAX) : "",
    footerLines: Array.isArray(stored?.footerLines)
      ? stored.footerLines
          .filter((l): l is string => typeof l === "string" && !!l.trim())
          .map((l) => l.trim().slice(0, LETTERHEAD_FOOTER_LINE_MAX))
          .slice(0, LETTERHEAD_FOOTER_MAX_LINES)
      : [],
  };
}
