import { Component, useEffect, type ReactNode } from "react";
import messages from "../i18n/page-recovery.json";

const RETRY_KEY = "sitekeep.lastPageReload";
const LOAD_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

/**
 * Only react to a failed visible page or boot, never to background prefetches.
 * A different hashed entry in fresh HTML confirms this tab predates a deploy.
 * Reload in place: the session, URL and pending sign-in destination survive.
 */
export async function recoverPage(error: unknown, signal: AbortSignal): Promise<void> {
  if (!(error instanceof Error) || !LOAD_ERROR.test(error.message) || navigator.onLine === false) return;
  try {
    const current = document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute("src");
    if (!current) return;
    const res = await fetch("/", { cache: "no-store", signal });
    if (!res.ok || res.redirected || !res.headers.get("content-type")?.includes("text/html")) return;
    const next = (await res.text()).match(/<script\b[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/i)?.[1];
    if (signal.aborted || !next || next === current) return;

    // Guard even if two servers briefly present different builds. Fail closed if storage is blocked.
    const now = Date.now();
    if (now - Number(sessionStorage.getItem(RETRY_KEY)) < 60_000) return;
    sessionStorage.setItem(RETRY_KEY, String(now));
    location.reload();
  } catch {
    // Offline, navigation away or blocked storage: leave the manual action available.
  }
}

/** The language chunk itself may have failed, so keep these few messages in the entry bundle. */
export function PageLoadFailure({ error }: { error: unknown }) {
  useEffect(() => {
    const controller = new AbortController();
    void recoverPage(error, controller.signal);
    return () => controller.abort();
  }, [error]);

  const lang = document.documentElement.lang;
  const text = lang === "vi" ? messages.vi : lang === "tr" ? messages.tr : messages.en;
  return (
    <div className="page" role="alert">
      <h1>{text.heading}</h1>
      <p>{text.hint}</p>
      <button className="primary" onClick={() => location.reload()}>{text.retry}</button>
    </div>
  );
}

type BoundaryState = { failed: false } | { failed: true; error: unknown };

/** Keep the rest of the shell navigable when a lazy route fails. */
export class PageBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: true, error };
  }

  render() {
    return this.state.failed ? <PageLoadFailure error={this.state.error} /> : this.props.children;
  }
}
