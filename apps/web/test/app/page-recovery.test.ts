import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageLoadFailure, recoverPage } from "../../src/app/PageRecovery";

const missing = new TypeError("Failed to fetch dynamically imported module: https://example.org/assets/OAuthConsent-old.js");
const shell = (version: string) =>
  new Response('<script nonce="abc" type="module" crossorigin src="/assets/index-' + version + '.js"></script>', {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

function browser() {
  const reload = vi.fn();
  const storage = new Map([["sitekeep.returnTo", "/administration?tab=storage"]]);
  const fetch = vi.fn(async () => shell("new"));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", { reload });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("document", {
    documentElement: { lang: "vi" },
    querySelector: () => ({ getAttribute: () => "/assets/index-old.js" }),
  });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  return { reload, storage, fetch };
}

afterEach(() => vi.unstubAllGlobals());

describe("page loading after a deployment", () => {
  it("reloads a stale login tab once and keeps the requested admin page", async () => {
    const { reload, storage, fetch } = browser();
    await recoverPage(missing, new AbortController().signal);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/", expect.objectContaining({ cache: "no-store" }));
    await recoverPage(missing, new AbortController().signal);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.get("sitekeep.returnTo")).toBe("/administration?tab=storage");
  });

  it("never refreshes on a matching build, a proxy error or a lost connection", async () => {
    const { reload, fetch } = browser();
    fetch.mockResolvedValueOnce(shell("old")).mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    for (let i = 0; i < 3; i++) await recoverPage(missing, new AbortController().signal);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not replace another page or reload without a usable loop guard", async () => {
    const { reload } = browser();
    const nav = new AbortController();
    const pending = recoverPage(missing, nav.signal);
    nav.abort();
    await pending;
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw Error("denied"); } });
    await recoverPage(missing, new AbortController().signal);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not check for updates for unrelated errors or offline", async () => {
    const { reload, fetch } = browser();
    await recoverPage(new Error("render error"), new AbortController().signal);
    vi.stubGlobal("navigator", { onLine: false });
    await recoverPage(missing, new AbortController().signal);
    expect(fetch).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("offers a Vietnamese retry action without echoing the exception or requiring a lazy translation", () => {
    browser();
    const html = renderToStaticMarkup(createElement(PageLoadFailure, { error: missing }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Tải lại trang");
    expect(html).not.toContain("OAuthConsent");
  });
});
