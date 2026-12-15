/**
 * The two tabs of Model Görüntüleyici (docs/modules/autodesk-viewer.md#model-viewer-tabs): "IFC (OpenBIM)", the
 * core's own viewer, and "Autodesk", the Autodesk Viewer module's APS Viewer (web capability `autodeskViewer.tab`).
 * The open tab is in the address (`viewer?motor=autodesk`); without one the person's last choice is used, unless the
 * address already belongs to one of the two (an IFC version `v=…`, a file version for the Autodesk tab `file=…`).
 */

export const MOTORS = ["ifc", "autodesk"] as const;
export type Motor = (typeof MOTORS)[number];

/** Query parameter of the open tab (Turkish, like `bolum`, `sekme`). */
export const MOTOR_PARAM = "motor";

/** Parameters the IFC viewer opens with (links in e-mails, issues, the search palette, the file drawer). */
const IFC_PARAMS = ["v", "issue", "vp", "select", "set", "view", "clash", "ct", "cmp", "markup", "split", "clashlist", "takvim", "sor", "ara", "durum", "tur", "klasor", "tarih", "disiplin"];
/**
 * Parameters of the Autodesk tab (the module's own: `file` and `version`, a SiteKeep file version opened from
 * Dokümanlar; `urn` of links made before Autodesk Viewer 0.3.0, which the tab answers with its empty state).
 */
const AUTODESK_PARAMS = ["file", "urn"];

export function isMotor(v: unknown): v is Motor {
  return typeof v === "string" && (MOTORS as readonly string[]).includes(v);
}

/**
 * Which tab opens. `available`: the Autodesk tab exists (module installed and licensed); without it always IFC.
 * Order: `?motor=` → the address's own parameters → the remembered choice → IFC.
 */
export function chooseMotor(params: URLSearchParams, remembered: string | null, available: boolean): Motor {
  if (!available) return "ifc";
  const asked = params.get(MOTOR_PARAM);
  if (isMotor(asked)) return asked;
  if (AUTODESK_PARAMS.some((k) => params.has(k))) return "autodesk";
  if (IFC_PARAMS.some((k) => params.has(k))) return "ifc";
  return isMotor(remembered) ? remembered : "ifc";
}

/** The address search of a tab: the other parameters stay (each tab keeps its own cheap state there). */
export function motorSearch(params: URLSearchParams, motor: Motor): string {
  const next = new URLSearchParams(params);
  next.set(MOTOR_PARAM, motor);
  return `?${next.toString()}`;
}

/**
 * Address of Model Görüntüleyici on a tab (SDK 0.33.0 `modelViewerPath`): "Autodesk'te aç" in the file drawer and the
 * old /autodesk-viewer address lead here. Empty values are left out.
 */
export function modelViewerPath(projectId: string, motor: Motor, params: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams({ [MOTOR_PARAM]: motor });
  for (const [k, v] of Object.entries(params)) if (k !== MOTOR_PARAM && v) q.set(k, v);
  return `/projects/${projectId}/viewer?${q.toString()}`;
}

/** The old "Autodesk Görüntüleyici" page (/autodesk-viewer?urn=…): the same file on the Autodesk tab, under /projects/:pid/. */
export function autodeskViewerRedirect(search: string): string {
  const q = new URLSearchParams(search);
  q.delete(MOTOR_PARAM);
  const rest = q.toString();
  return `viewer?${MOTOR_PARAM}=autodesk${rest ? `&${rest}` : ""}`;
}

/** Local memory of the last tab, per person (a convenience: storage may be blocked). */
export function motorStorageKey(userId: string): string {
  return `sitekeep.modelViewer.motor.${userId}`;
}

export function readRememberedMotor(userId: string | undefined): Motor | null {
  if (!userId) return null;
  try {
    const v = localStorage.getItem(motorStorageKey(userId));
    return isMotor(v) ? v : null;
  } catch {
    return null;
  }
}

export function rememberMotor(userId: string | undefined, motor: Motor): void {
  if (!userId) return;
  try {
    localStorage.setItem(motorStorageKey(userId), motor);
  } catch {
    /* storage blocked: the tab is simply not remembered */
  }
}

/** The Dokümanlar folder the viewer was opened from (`?from=<folder id>`). */
export const FROM_PARAM = "from";

/**
 * The IFC viewer opened from Dokümanlar: `v=` the version(s) and `from=` the folder it was opened from, so the viewer
 * shows a "← <klasör>" link back to it. `extra` adds further parameters (`cmp`).
 */
export function ifcViewerPath(projectId: string, versionIds: string, fromFolder?: string | null, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ v: versionIds, ...extra });
  if (fromFolder) q.set(FROM_PARAM, fromFolder);
  return `/projects/${projectId}/viewer?${q.toString().replace(/%2C/gi, ",")}`;
}

/**
 * Keeping the other tab's viewer while one is in front (desktop): switching back shows the model at once, with its
 * camera, selection and open panels, instead of loading it again. The hidden viewer is paused (no frames, no GPU
 * work). It is let go (and loads again on return, as before) when keeping it costs too much.
 */
/** A hidden viewer unused this long is let go. */
export const KEEP_HIDDEN_MS = 10 * 60_000;
/**
 * A hidden IFC viewer with more triangles than this is let go. The heaviest model measured so far (T1 KMO, a Revit
 * model converted to IFC: 960 elements, 11.4 M triangles, a 29 MB viewer file) is kept; twice that is not.
 */
export const KEEP_MAX_TRIANGLES = 20_000_000;
/** The page's JavaScript heap is this full (Chrome's performance.memory): hidden viewers are let go. */
export const KEEP_MAX_HEAP_SHARE = 0.7;
/** How often the memory is looked at while a viewer is hidden. */
export const KEEP_CHECK_MS = 30_000;

export type KeepReason = "phone" | "unused" | "large" | "memory" | "context-lost";

export interface KeepInput {
  /** Phone width: one viewer at a time, as before (the browser cache makes the reload faster). */
  phone: boolean;
  /** How long it has been hidden (ms). */
  hiddenForMs: number;
  /** Triangles of the IFC viewer's models (null: not known, e.g. the Autodesk tab). */
  triangles: number | null;
  /** performance.memory where the browser has it. */
  heap?: { used: number; limit: number } | null;
  /** Its WebGL context was lost. */
  contextLost?: boolean;
}

/** Whether a hidden viewer is kept; the reason when it is let go. */
export function keepHiddenViewer(i: KeepInput, hiddenMs = KEEP_HIDDEN_MS): { keep: true } | { keep: false; reason: KeepReason } {
  if (i.phone) return { keep: false, reason: "phone" };
  if (i.contextLost) return { keep: false, reason: "context-lost" };
  if (i.triangles !== null && i.triangles > KEEP_MAX_TRIANGLES) return { keep: false, reason: "large" };
  if (i.heap && i.heap.limit > 0 && i.heap.used / i.heap.limit > KEEP_MAX_HEAP_SHARE) return { keep: false, reason: "memory" };
  if (i.hiddenForMs >= hiddenMs) return { keep: false, reason: "unused" };
  return { keep: true };
}

/** performance.memory (Chrome) or null. */
export function heapUsage(): { used: number; limit: number } | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return m && m.jsHeapSizeLimit ? { used: m.usedJSHeapSize, limit: m.jsHeapSizeLimit } : null;
}
