/**
 * Counting approximate geometry of a converted model from its element index (model/geometry.ts has the route and
 * the reasons). Kept apart from the routes so the conversion job can count without the request helpers.
 */
import { readFile } from "node:fs/promises";
import type { ModelGeometryQuality } from "@sitekeep/shared";
import { modelFormatFor, type ModelFormat } from "../files/model-formats.js";
import type { IndexFile } from "../jobs/version-index.js";
import { ModelIndex } from "./model-index.js";

export interface GeometryCount {
  quality: ModelGeometryQuality;
  /** GlobalId → reason code of each approximate element. */
  elements: Map<string, string>;
}

const counted = new WeakMap<ModelIndex, GeometryCount>();

/** Counts the elements of an index with a module's classifier (cached per loaded index). */
export function countGeometry(index: ModelIndex, classify: NonNullable<ModelFormat["geometry"]>): GeometryCount {
  const hit = counted.get(index);
  if (hit) return hit;
  const quality: ModelGeometryQuality = { exact: 0, approximate: 0, hidden: 0, byReason: {} };
  const elements = new Map<string, string>();
  const shapes = index.hasGeometry;
  for (const guid of index.guids) {
    const el = index.element(guid);
    if (!el) continue;
    let props: Map<string, string | number | boolean> | null = null;
    const kind = classify({
      cls: el.cls.toUpperCase(),
      prop: (key) => (props ??= index.props(el)).get(key),
      drawn: shapes ? index.shape(guid) !== null : null,
    });
    if (!kind) continue;
    if (kind === "exact") quality.exact++;
    else if (kind === "hidden") quality.hidden++;
    else {
      quality.approximate++;
      quality.byReason[kind] = (quality.byReason[kind] ?? 0) + 1;
      elements.set(guid, kind);
    }
  }
  const out = { quality, elements };
  counted.set(index, out);
  return out;
}

/** The classifier of the module that converted a file; null for IFC and when the module cannot tell (or is off). */
export function geometryClassifier(fileName: string): NonNullable<ModelFormat["geometry"]> | null {
  const format = modelFormatFor(fileName);
  return format?.geometry ? (el) => format.geometry!(el) : null;
}

/** Counts a freshly written index file (the conversion job); null when there is nothing to count. */
export async function countIndexFile(file: string, fileName: string): Promise<ModelGeometryQuality | null> {
  const classify = geometryClassifier(fileName);
  if (!classify) return null;
  const parsed = JSON.parse(await readFile(file, "utf8")) as IndexFile;
  const { quality } = countGeometry(ModelIndex.of(parsed), classify);
  return quality.exact + quality.approximate + quality.hidden > 0 ? quality : null;
}
