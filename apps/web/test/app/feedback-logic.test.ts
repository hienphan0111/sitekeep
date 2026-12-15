// The feedback panel's logic (docs/features/FEEDBACK.md): context, image checks, the request body.
import { describe, expect, it } from "vitest";
import { FEEDBACK_MAX_ATTACHMENTS, FEEDBACK_MAX_ATTACHMENT_BYTES } from "@sitekeep/shared";
import {
  buildContext,
  buildRequest,
  canSend,
  dataUrlBytes,
  filterQuery,
  imageProblem,
  isViewerPage,
  newDraft,
  parseUserAgent,
  pastedName,
  projectIdOf,
  rightPanelsWidth,
  statusTone,
  withImage,
} from "../../src/features/feedback/feedback-logic";
import { cdata } from "../../src/shared/lib/screenshot";

const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const WIN_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0";
const PID = "0b6c6f9e-1f2a-4c3d-9e8f-123456789abc";

describe("feedback panel logic", () => {
  it("names the browser and the system", () => {
    expect(parseUserAgent(MAC_CHROME)).toEqual({ browser: "Chrome 142", os: "macOS" });
    expect(parseUserAgent(WIN_EDGE)).toEqual({ browser: "Edge 142", os: "Windows" });
    expect(parseUserAgent(IPHONE)).toEqual({ browser: "Safari 18", os: "iOS" });
    expect(parseUserAgent(ANDROID_FIREFOX)).toEqual({ browser: "Firefox 133", os: "Android" });
    expect(parseUserAgent("curl/8")).toEqual({ browser: "", os: "" });
  });

  it("builds the context without query, hash or anything else", () => {
    const ctx = buildContext({
      pathname: `/projects/${PID}/files?q=gizli#x`,
      userAgent: MAC_CHROME,
      language: "tr",
      screen: { width: 1920, height: 1080 },
      viewport: { width: 1280, height: 720 },
      appVersion: "1.4.0",
    });
    expect(ctx).toEqual({ path: `/projects/${PID}/files`, browser: "Chrome 142", os: "macOS", language: "tr", screen: "1920×1080 · 1280×720", appVersion: "1.4.0" });
    expect(Object.keys(buildContext({ pathname: "/home", userAgent: "x", language: "en", screen: { width: 1, height: 1 }, viewport: { width: 1, height: 1 }, appVersion: null }))).toEqual([
      "path",
      "language",
      "screen",
    ]);
  });

  it("links the project of the page", () => {
    expect(projectIdOf(`/projects/${PID}/issues/abc`)).toBe(PID);
    expect(projectIdOf(`/projects/${PID}`)).toBe(PID);
    expect(projectIdOf("/projects")).toBeNull();
    expect(projectIdOf("/administration")).toBeNull();
  });

  it("checks the image: type and size; one image, the newest replaces the previous (screenshot too)", () => {
    expect(FEEDBACK_MAX_ATTACHMENTS).toBe(1);
    expect(imageProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(imageProblem({ type: "image/gif", size: 10 })).toBe("type");
    expect(imageProblem({ type: "image/svg+xml", size: 10 })).toBe("type");
    expect(imageProblem({ type: "image/jpeg", size: FEEDBACK_MAX_ATTACHMENT_BYTES + 1 })).toBe("size");
    const img = (key: string, screenshot = false) => ({ key, name: `${key}.png`, type: "image/png", size: 1, dataUrl: "data:image/png;base64,AAAA", screenshot });
    expect(withImage([], img("a")).map((i) => i.key)).toEqual(["a"]);
    expect(withImage([img("a")], img("shot", true)).map((i) => i.key)).toEqual(["shot"]);
    expect(withImage([img("shot", true)], img("b")).map((i) => i.key)).toEqual(["b"]);
  });

  it("measures data URLs and names pasted images", () => {
    expect(dataUrlBytes("data:image/png;base64,AAAA")).toBe(3);
    expect(dataUrlBytes("data:image/png;base64,AAA=")).toBe(2);
    expect(pastedName("image/jpeg", new Date(2026, 11, 2, 9, 5, 7))).toBe("pasted-20261202-090507.jpg");
    expect(pastedName("image/png", new Date(2026, 0, 1, 0, 0, 0))).toBe("pasted-20260101-000000.png");
  });

  it("starts a draft with the kind's category, needs a description, builds the request", () => {
    const d = newDraft("problem");
    expect(d.category).toBe("bug");
    expect(newDraft("idea").category).toBe("idea");
    expect(canSend(d)).toBe(false);
    expect(canSend({ ...d, message: "   " })).toBe(false);
    const ready = { ...d, title: "  ", message: " Filtre gidiyor ", images: [{ key: "i1", name: "a.png", type: "image/png", size: 3, dataUrl: "data:image/png;base64,AAAA", screenshot: true }] };
    expect(canSend(ready)).toBe(true);
    expect(buildRequest(ready, "projects/:id/issues", PID, { path: "/x" })).toEqual({
      kind: "problem",
      category: "bug",
      title: null,
      message: "Filtre gidiyor",
      page: "projects/:id/issues",
      projectId: PID,
      context: { path: "/x" },
      attachments: [{ name: "a.png", dataUrl: "data:image/png;base64,AAAA", screenshot: true }],
    });
  });

  it("gives every status a tone and builds filter queries", () => {
    expect(["new", "reviewing", "planned", "done", "closed"].map((s) => statusTone(s as never))).toEqual(["info", "warn", "accent", "ok", "muted"]);
    expect(filterQuery({})).toBe("");
    expect(filterQuery({ status: "new", q: undefined, kind: "" }, { format: "csv" })).toBe("?status=new&format=csv");
    expect(filterQuery({ q: "GB-0001 filtre" })).toBe("?q=GB-0001+filtre");
  });

  it("keeps the page's styles valid XML in the screenshot (CSS nesting uses &)", () => {
    expect(cdata(".a { & .b { color: red } } a > b {}")).toBe("<![CDATA[.a { & .b { color: red } } a > b {}]]>");
    expect(cdata("x]]>y")).toBe("<![CDATA[x]]]]><![CDATA[>y]]>");
  });

  it("moves the edge button out of the model viewer's right panels", () => {
    expect(isViewerPage(`/projects/${PID}/viewer`)).toBe(true);
    expect(isViewerPage(`/projects/${PID}/open/abc`)).toBe(true);
    expect(isViewerPage(`/projects/${PID}/issues`)).toBe(false);
    const box = (left: number, right: number, height = 500) => ({ getBoundingClientRect: () => ({ left, right, width: right - left, height }) });
    const doc = (els: object[]) => ({ querySelectorAll: () => els }) as unknown as Document;
    expect(rightPanelsWidth(doc([]), 1440)).toBe(0);
    // The properties panel at the right edge (320 px) and a tool panel inside the canvas (not at the edge).
    expect(rightPanelsWidth(doc([box(1120, 1440), box(700, 1000)]), 1440)).toBe(320);
    // Hidden panels do not count.
    expect(rightPanelsWidth(doc([box(1120, 1440, 0)]), 1440)).toBe(0);
  });
});
