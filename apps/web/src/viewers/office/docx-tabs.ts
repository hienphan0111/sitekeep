/**
 * Tab stops drawn by docx-preview, set right.
 *
 * docx-preview (experimental mode) widens each tab some 500 ms after drawing, by measuring the page.
 * Its measurement goes wrong when the paragraph has a negative indent (common in letterhead
 * headers: logo · title · right tab · logo) and when the line already wrapped while measuring:
 * the tab comes out a few points too wide and the text or picture after it falls to the next line.
 * Word keeps it on the same line. Here such a tab is narrowed, at most MAX_DROP_PT, until what
 * follows it fits on its line again; when no width fits, the tab is left as it was.
 */

/** docx-preview widens tabs this long after drawing (refreshTabStops). */
export const DOCX_TAB_DELAY_MS = 500;

/** A tab is narrowed by at most this much: a larger gap is a real wrap, not a rounding error. */
const MAX_DROP_PT = 24;

/**
 * The widest spacing (whole points, below `spacing`) at which `wraps` says the line no longer wraps,
 * or null when none within MAX_DROP_PT does.
 */
export function fitTabSpacing(
  spacing: number,
  wraps: (pt: number) => boolean,
): number | null {
  for (
    let s = Math.ceil(spacing) - 1;
    s >= Math.max(0, spacing - MAX_DROP_PT);
    s--
  ) {
    if (!wraps(s)) return s;
  }
  return null;
}

/** The first visible thing after the tab in its paragraph: a picture or a non-blank text. */
function nextContent(tab: HTMLElement, p: HTMLElement): Node | null {
  const walker = document.createTreeWalker(
    p,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  walker.currentNode = tab;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (tab.contains(n)) continue;
    if (
      n.nodeType === Node.TEXT_NODE
        ? /[^\s ​]/.test((n as Text).data)
        : n.nodeName === "IMG" || n.nodeName === "svg"
    )
      return n;
  }
  return null;
}

function topOf(n: Node): number {
  if (n.nodeType !== Node.TEXT_NODE)
    return (n as Element).getBoundingClientRect().top;
  const r = document.createRange();
  r.selectNodeContents(n);
  return r.getClientRects()[0]?.top ?? 0;
}

/** Narrows the tabs whose following text or picture wrapped to the next line (see above). */
export function fitWrappedDocxTabs(root: HTMLElement): void {
  for (const tab of root.querySelectorAll<HTMLElement>(".docx-tab-stop")) {
    const spacing = parseFloat(tab.style.wordSpacing);
    const p = tab.closest("p");
    if (!(spacing > 0) || !p) continue;
    const next = nextContent(tab, p);
    if (!next) continue;
    const wrapped = () => topOf(next) >= tab.getBoundingClientRect().bottom - 1;
    if (!wrapped()) continue;
    const fit = fitTabSpacing(spacing, (pt) => {
      tab.style.wordSpacing = `${pt}pt`;
      return wrapped();
    });
    tab.style.wordSpacing = `${fit ?? spacing}pt`;
  }
}
