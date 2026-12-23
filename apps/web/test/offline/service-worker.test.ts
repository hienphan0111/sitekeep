import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

const origin = "https://cde.test";
const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const html = '<div id="root"></div><script src="/assets/index-1.js"></script><link href="/assets/site.css">';
const text = (body: string, type: string, status = 200, policy = "public") =>
  new Response(body, { status, headers: { "content-type": type, "cache-control": policy } });
const script = () => text("boot()", "text/javascript; charset=utf-8");
const inputUrl = (input: string | Request) => new URL(typeof input === "string" ? input : input.url, origin);

function worker() {
  const entries = new Map<string, Map<string, Response>>();
  const open = (name: string) => {
    if (!entries.has(name)) entries.set(name, new Map());
    const store = entries.get(name)!;
    const key = (input: string | Request) => inputUrl(input).href;
    return {
      match: async (input: Request | string) => store.get(key(input))?.clone(),
      put: async (input: Request | string, res: Response) => { store.set(key(input), res.clone()); },
      delete: async (input: Request | string) => store.delete(key(input)),
      keys: async () => Array.from(store.keys(), (u) => new Request(u)),
    };
  };
  const network = new Map<string, Response>();
  const fetch = async (input: string | Request) => {
    const res = network.get(inputUrl(input).pathname);
    if (!res) throw Error("offline");
    return res.clone();
  };
  const listeners: Record<string, (event: object) => void> = {};
  const self = {
    location: new URL(origin), skipWaiting: async () => {},
    addEventListener(type: string, callback: (event: object) => void) { listeners[type] = callback; },
  };
  const caches = {
    open, keys: async () => Array.from(entries.keys()), delete: async (name: string) => entries.delete(name),
    match: (input: Request | string, opts: { cacheName: string }) => open(opts.cacheName).match(input),
  };
  runInNewContext(source, { self, caches, fetch, Request, Response, Headers, URL });
  async function dispatch(type: string, data: object) {
    let response: Promise<Response> | undefined;
    const work: Promise<unknown>[] = [];
    listeners[type]({
      ...data, respondWith(value: Promise<Response>) { response = value; },
      waitUntil(promise: Promise<unknown>) { work.push(promise); },
    });
    const res = await response;
    await Promise.all(work);
    return res;
  }
  return {
    network, shell: open("sitekeep-shell-v2-nni"), assets: open("sitekeep-assets-v2-nni"),
    install: () => dispatch("install", {}),
    read(path: string, navigate = false) {
      const request = new Request(origin + path);
      if (navigate) Object.defineProperty(request, "mode", { value: "navigate" });
      return dispatch("fetch", { request });
    },
  };
}

it("preloads a usable shell with valid modules and styles, and keeps them available offline", async () => {
  const sw = worker();
  sw.network.set("/", text(html, "text/html; charset=utf-8"));
  sw.network.set("/assets/index-1.js", script());
  sw.network.set("/assets/site.css", text(".test {}", "text/css"));
  await sw.install();
  sw.network.clear();
  expect(await (await sw.read("/projects/plan", true))?.text()).toBe(html);
  expect(await (await sw.read("/assets/index-1.js"))?.text()).toBe("boot()");
  expect(await (await sw.read("/assets/site.css"))?.text()).toBe(".test {}");
});

it.each([
  ["HTML fallback", () => text(html, "text/html; charset=utf-8")],
  ["404", () => text("gone", "application/javascript", 404)],
  ["wrong MIME", () => text("{}", "application/json")],
  ["private", () => text("secret", "text/javascript", 200, "private, no-cache")],
  ["no-store", () => text("never", "text/javascript", 200, "no-store")],
] as const)("evicts %s from an existing cache and refuses to store it in preloads and fetches", async (_, bad) => {
  const sw = worker();
  const url = "/assets/index-1.js";
  await sw.assets.put(url, bad());
  sw.network.set(url, script());
  expect(await (await sw.read(url))?.text()).toBe("boot()");
  await sw.assets.delete(url);
  await sw.shell.put("/", text("working offline shell", "text/html"));
  sw.network.set("/", text(html, "text/html"));
  sw.network.set(url, bad());
  sw.network.set("/assets/site.css", text(".test {}", "text/css"));
  await sw.install();
  expect(await sw.assets.match(url)).toBeUndefined();
  expect(await (await sw.shell.match("/"))?.text()).toBe("working offline shell");
  await sw.read(url);
  expect(await sw.assets.match(url)).toBeUndefined();
});

it("never serves the offline index as a missing asset, even on direct navigation", async () => {
  const sw = worker();
  await sw.shell.put("/", text(html, "text/html"));
  await sw.assets.put("/assets/obsolete.mjs", text(html, "text/html"));
  expect(await sw.read("/assets/obsolete.mjs", true)).toBeUndefined();
  await expect(sw.read("/assets/obsolete.mjs")).rejects.toThrow("offline");
  expect(await sw.assets.match("/assets/obsolete.mjs")).toBeUndefined();
  expect(await (await sw.read("/projects/123/assets/old", true))?.text()).toBe(html);
});

it("does not confuse an icon or the manifest with a page, and does not store private navigation", async () => {
  const sw = worker();
  const url = "/icons/logo.png";
  await sw.shell.put(url, text(html, "text/html"));
  sw.network.set(url, text("icon", "image/png"));
  expect(await (await sw.read(url))?.text()).toBe("icon");
  sw.network.set("/manifest.webmanifest", text(html, "text/html"));
  await sw.read("/manifest.webmanifest");
  expect(await sw.shell.match("/manifest.webmanifest")).toBeUndefined();
  sw.network.set("/login", text("private", "text/html", 200, "no-store"));
  await sw.read("/login", true);
  expect(await sw.shell.match("/")).toBeUndefined();
});
