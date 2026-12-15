/** Default theme: light without a choice in this browser, even when the operating system is dark. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME, resolvedTheme, setThemeChoice, themeChoice } from "../../src/shared/lib/theme";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }), dispatchEvent: () => true });
  vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string> } });
});
afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("is light without a choice, though the system is dark", () => {
    expect(DEFAULT_THEME).toBe("light");
    expect(themeChoice()).toBe("light");
    expect(resolvedTheme()).toBe("light");
  });

  it("keeps 'system' and 'dark' as explicit choices; light is stored as no choice", () => {
    setThemeChoice("system");
    expect(themeChoice()).toBe("system");
    expect(resolvedTheme()).toBe("dark");
    setThemeChoice("dark");
    expect(themeChoice()).toBe("dark");
    setThemeChoice("light");
    expect(store.size).toBe(0);
    expect(themeChoice()).toBe("light");
  });

  it("falls back to light when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(themeChoice()).toBe("light");
  });
});
