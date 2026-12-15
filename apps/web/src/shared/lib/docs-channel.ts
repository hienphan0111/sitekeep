/**
 * Dokümanlar changes, told to the other tabs of this browser (BroadcastChannel, one channel per project): an
 * upload, a deletion, a move or rename, a folder change. Model Görüntüleyici listens and reloads its model list,
 * so a model uploaded in another tab shows up and a deleted one goes away without reloading the page.
 *
 * The API client (shared/api/client.ts) announces every successful write under a project's files, folders,
 * versions or trash, wherever in the app it was made. Browsers without BroadcastChannel simply get no news; the
 * viewer still reloads its list when its tab gets the focus back.
 */

export type DocsChange = "files" | "folders" | "versions" | "trash";

export const docsChannelName = (pid: string) => `sitekeep.docs.${pid}`;

const WRITE_PATH = /^\/projects\/([^/?]+)\/(files|folders|versions|trash|model-conversions)(?:[/?]|$)/;

/** The project and kind of Dokümanlar change a successful API write makes; null for any other request. */
export function docsChangeOf(method: string, url: string): { projectId: string; kind: DocsChange } | null {
  if (method.toUpperCase() === "GET") return null;
  const m = WRITE_PATH.exec(url);
  if (!m) return null;
  const kind = m[2] === "model-conversions" ? "versions" : (m[2] as DocsChange);
  return { projectId: m[1]!, kind };
}

function channel(pid: string): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(docsChannelName(pid));
  } catch {
    return null;
  }
}

/** Tells the other tabs that Dokümanlar changed in this project. */
export function announceDocsChange(pid: string, kind: DocsChange): void {
  const ch = channel(pid);
  if (!ch) return;
  try {
    ch.postMessage({ kind, at: Date.now() });
  } catch {
    // Nothing to tell then.
  } finally {
    ch.close();
  }
}

/** Calls `onChange` when another tab changes this project's Dokümanlar. Returns the unsubscribe function. */
export function listenDocsChanges(pid: string, onChange: (kind: DocsChange) => void): () => void {
  const ch = channel(pid);
  if (!ch) return () => {};
  ch.onmessage = (e: MessageEvent<{ kind?: DocsChange }>) => onChange(e.data?.kind ?? "files");
  return () => ch.close();
}
