/**
 * Light / dark theme (#207 §9). The choice ("system", "light", "dark") is kept in this browser; without one the
 * theme is light (a dark operating system no longer turns SiteKeep dark by itself). "system" follows the operating
 * system and changes with it. The page reads `<html data-theme="light|dark">`
 * (theme-dark.css); a dark theme is also a contrast check of the tokens (test/app/contrast.test.ts).
 */
export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

const KEY = "cde.theme";
export const THEME_CHANGED = "sitekeep:theme";
/** Without a choice in this browser. */
export const DEFAULT_THEME: ThemeChoice = "light";

export function themeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return (THEME_CHOICES as readonly string[]).includes(v ?? "") ? (v as ThemeChoice) : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const systemDark = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export function resolvedTheme(choice = themeChoice()): "light" | "dark" {
  return choice === "system" ? (systemDark() ? "dark" : "light") : choice;
}

export function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === DEFAULT_THEME) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
  document.documentElement.dataset.theme = resolvedTheme(choice);
  window.dispatchEvent(new Event(THEME_CHANGED));
}

/** Once at start: the theme now and whenever the system one changes (for "system"). */
export function startTheme() {
  applyTheme();
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if (themeChoice() === "system") applyTheme();
  });
}
