/**
 * SiteKeep mark (docs/brand/README.md): the four ISO 19650 states stacked, bottom to top WIP (grey),
 * Shared (amber), Published (green), Archive (navy) with a keyhole. The same mark as on sitekeep.org and in
 * public/brand/sitekeep-mark.svg, at every size. The archive layer's navy comes from --brand-mark-top/-left/-right:
 * the dark top bar and the dark theme set the lighter navy of sitekeep-mark-dark.svg so it does not vanish.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <polygon points="10,70 50,90 50,100 10,80" fill="#9AA5B1" />
      <polygon points="50,90 90,70 90,80 50,100" fill="#7D8995" />
      <polygon points="10,56 50,76 50,86 10,66" fill="#F2A33A" />
      <polygon points="50,76 90,56 90,66 50,86" fill="#D9861C" />
      <polygon points="10,42 50,62 50,72 10,52" fill="#3B9A6B" />
      <polygon points="50,62 90,42 90,52 50,72" fill="#2E7D55" />
      <polygon points="50,2 90,22 50,42 10,22" style={{ fill: "var(--brand-mark-top, #2E5A8A)" }} />
      <polygon points="10,22 50,42 50,52 10,32" style={{ fill: "var(--brand-mark-left, #1F3A5F)" }} />
      <polygon points="50,42 90,22 90,32 50,52" style={{ fill: "var(--brand-mark-right, #162B47)" }} />
      <circle cx="50" cy="19" r="5" fill="#FFFFFF" />
      <polygon points="47,21 53,21 55,30 45,30" fill="#FFFFFF" />
    </svg>
  );
}

// The product name is not translated (docs/brand/README.md).
const SITE = "Site";
const KEEP = "Keep";

/** "SiteKeep" wordmark: "Site" in the text colour (navy on light, white on dark), "Keep" in amber. */
export function BrandName({ edition }: { edition?: string }) {
  return (
    <span className="brand-name">
      <span className="brand-name-site">{SITE}</span>
      <span className="brand-name-keep">{KEEP}</span>
      {edition && <span className="brand-edition">{edition}</span>}
    </span>
  );
}
