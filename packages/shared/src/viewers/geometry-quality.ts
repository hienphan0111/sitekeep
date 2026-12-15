/**
 * The "Geometri %77 tam" badge of a converted model version (Documents' file drawer, the model list): the share of
 * elements drawn with their own shape, counted per element (IfcSummary.source.geometry). The converter's own box
 * count (`approximated`) is not used for it: it also counts floors whose outline was read, so it can be far too low.
 */
import type { IfcSummary } from "../core/types.js";

export type GeometryLevel = "ok" | "warn" | "bad";

export interface GeometryShare {
  /** Whole percent of the counted elements drawn with their own shape (rounded down: 99.6 % is not "100"). */
  percent: number;
  /** ≥ 90 %: "ok" (quiet), 70–90 %: "warn" (amber), < 70 %: "bad" (red). */
  level: GeometryLevel;
  /** Elements drawn with their own shape and approximately, and the reasons. */
  exact: number;
  approximate: number;
  byReason: Record<string, number>;
}

export const GEOMETRY_WARN_BELOW = 90;
export const GEOMETRY_BAD_BELOW = 70;

export function geometryLevel(percent: number): GeometryLevel {
  return percent < GEOMETRY_BAD_BELOW ? "bad" : percent < GEOMETRY_WARN_BELOW ? "warn" : "ok";
}

/** Null for IFC uploads, versions not counted yet and models with nothing to count. */
export function geometryShare(summary: IfcSummary | null | undefined): GeometryShare | null {
  const g = summary?.source?.geometry;
  if (!g) return null;
  const total = g.exact + g.approximate;
  if (total <= 0) return null;
  const percent = Math.floor((g.exact / total) * 100);
  return { percent, level: geometryLevel(percent), exact: g.exact, approximate: g.approximate, byReason: g.byReason ?? {} };
}
