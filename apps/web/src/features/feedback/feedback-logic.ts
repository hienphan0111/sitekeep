/**
 * The feedback panel's logic without React (docs/features/FEEDBACK.md): the context shown before sending,
 * the image checks, the request body and small helpers of the lists. Tested in test/app/feedback-logic.test.ts.
 */
import {
  FEEDBACK_ATTACHMENT_TYPES,
  FEEDBACK_MAX_ATTACHMENTS,
  FEEDBACK_MAX_ATTACHMENT_BYTES,
  defaultFeedbackCategory,
  type FeedbackCategory,
  type FeedbackContext,
  type FeedbackKind,
  type FeedbackStatus,
  type NewFeedbackRequest,
} from "@sitekeep/shared";

/** Browser names by their user agent token, most specific first (Edge and Opera also say "Chrome"). */
const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\/(\d+)/, "Edge"],
  [/OPR\/(\d+)/, "Opera"],
  [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
  [/(?:CriOS|Chrome)\/(\d+)/, "Chrome"],
  [/Version\/(\d+)[.\d]* (?:Mobile\/\w+ )?Safari/, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** Browser and operating system from a user agent string: "Chrome 142", "macOS". */
export function parseUserAgent(ua: string): { browser: string; os: string } {
  let browser = "";
  for (const [re, name] of BROWSERS) {
    const m = re.exec(ua);
    if (m) {
      browser = `${name} ${m[1]}`;
      break;
    }
  }
  const os = SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? "";
  return { browser, os };
}

export interface ContextInput {
  pathname: string;
  userAgent: string;
  language: string;
  screen: { width: number; height: number };
  viewport: { width: number; height: number };
  appVersion: string | null;
}

/** What goes with the message: the page path without query or hash, browser, system, language, sizes. Nothing else. */
export function buildContext(input: ContextInput): FeedbackContext {
  const { browser, os } = parseUserAgent(input.userAgent);
  const path = (input.pathname.split(/[?#]/)[0] || "/").slice(0, 300);
  const ctx: FeedbackContext = {
    path: path.startsWith("/") ? path : `/${path}`,
    language: input.language.slice(0, 20),
    screen: `${input.screen.width}×${input.screen.height} · ${input.viewport.width}×${input.viewport.height}`,
  };
  if (browser) ctx.browser = browser;
  if (os) ctx.os = os;
  if (input.appVersion) ctx.appVersion = input.appVersion.slice(0, 40);
  return ctx;
}

/** The model viewer (and a model opened from the documents): the edge button moves out of its panels' way. */
export function isViewerPage(pathname: string): boolean {
  return /^\/projects\/[^/]+\/(viewer|coordination|open)(\/|$)/.test(pathname);
}

/** Panels of the viewer pinned to the right edge of the window (properties, tools): how wide they are together. */
export const VIEWER_RIGHT_PANELS = ".viewer .panel.right, .viewer-tool-panel .vt-panel, .viewer-right, [data-feedback-avoid]";

export function rightPanelsWidth(doc: Pick<Document, "querySelectorAll">, windowWidth: number): number {
  let width = 0;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(VIEWER_RIGHT_PANELS))) {
    const r = el.getBoundingClientRect();
    // Only what is visible and reaches the right edge.
    if (r.width > 0 && r.height > 0 && r.right >= windowWidth - 2) width = Math.max(width, windowWidth - r.left);
  }
  return Math.round(width);
}

/** "/projects/<id>/issues/…" → the project id; any other page → null. */
export function projectIdOf(pathname: string): string | null {
  const m = /^\/projects\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname);
  return m ? m[1]! : null;
}

export interface PendingImage {
  /** Local id for the list (not sent). */
  key: string;
  name: string;
  type: string;
  size: number;
  dataUrl: string;
  screenshot: boolean;
}

export type ImageProblem = "type" | "size";

/** Why an image cannot be used (null: it can). The server checks the same and the real type of the bytes. */
export function imageProblem(file: { type: string; size: number }): ImageProblem | null {
  if (!(FEEDBACK_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return "type";
  if (file.size > FEEDBACK_MAX_ATTACHMENT_BYTES) return "size";
  return null;
}

/**
 * The record's images after adding one: at most FEEDBACK_MAX_ATTACHMENTS (one for now), the newest wins,
 * so a screenshot replaces a picked image and the other way round.
 */
export function withImage(current: readonly PendingImage[], img: PendingImage): PendingImage[] {
  return [...current, img].slice(-FEEDBACK_MAX_ATTACHMENTS);
}

/** Bytes of a data URL's content (what the server will store). */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

/** Pasted images have no useful name ("image.png"): give them one with the time. */
export function pastedName(type: string, now = new Date()): string {
  const ext = type === "image/jpeg" ? "jpg" : type.replace("image/", "");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `pasted-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.${ext}`;
}

export interface Draft {
  kind: FeedbackKind;
  category: FeedbackCategory;
  title: string;
  message: string;
  images: PendingImage[];
}

export function newDraft(kind: FeedbackKind): Draft {
  return { kind, category: defaultFeedbackCategory(kind), title: "", message: "", images: [] };
}

/** The draft can be sent: a description is required; everything else is optional. */
export function canSend(d: Draft): boolean {
  return d.message.trim().length > 0;
}

/** The body of POST /feedback. */
export function buildRequest(d: Draft, page: string, projectId: string | null, context: FeedbackContext): NewFeedbackRequest {
  return {
    kind: d.kind,
    category: d.category,
    title: d.title.trim() || null,
    message: d.message.trim(),
    page,
    projectId,
    context,
    attachments: d.images.map((i) => ({ name: i.name, dataUrl: i.dataUrl, screenshot: i.screenshot })),
  };
}

/** Colour family of a status badge. */
export function statusTone(s: FeedbackStatus): "info" | "warn" | "accent" | "ok" | "muted" {
  return s === "new" ? "info" : s === "reviewing" ? "warn" : s === "planned" ? "accent" : s === "done" ? "ok" : "muted";
}

/** The query string of the administrators' list and export from the filters (empty values left out). */
export function filterQuery(f: Record<string, string | undefined>, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}
