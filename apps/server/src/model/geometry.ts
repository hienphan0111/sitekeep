/**
 * Approximate geometry of converted models (Revit through Connect): which elements the converter drew only
 * approximately (a bounding box, a beam as its box or with a rectangle for its section, a wall whose ends were not
 * read), and the share drawn with their own shape. The module that converted the model reads it per element from the
 * element index (`ModelFormat.geometry`); the index already holds the converter's properties, so versions converted
 * before this need no new conversion: they are counted the first time the viewer or the file drawer asks, and the
 * count is kept in the version's summary (`ifcSummary.source.geometry`) for the badges.
 *
 * GET /projects/:pid/versions/:vid/geometry → GlobalId → reason of the approximate elements (the viewer's
 * "Yaklaşık geometri" toggle and properties panel) and the counts.
 */
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { IfcSummary, ModelGeometryDto, ModelGeometryQuality } from "@sitekeep/shared";
import type { AppDeps } from "../app/deps.js";
import type { Db } from "../db/index.js";
import { fileVersions } from "../db/schema.js";
import type { ModelIndex } from "./model-index.js";
import { countGeometry, geometryClassifier } from "./geometry-count.js";
import { HttpError } from "../core/platform/http.js";
import { ifcVersion, versionModelIndex } from "./service.js";

const same = (a: ModelGeometryQuality | undefined, b: ModelGeometryQuality) => !!a && JSON.stringify(a) === JSON.stringify(b);

/** Keeps the count in the version's summary (only when it changed), so lists show the badge without the index. */
export async function storeGeometry(db: Db, versionId: string, summary: IfcSummary | null, quality: ModelGeometryQuality): Promise<void> {
  if (!summary?.source || same(summary.source.geometry, quality)) return;
  // Only that key: a conversion finishing meanwhile writes the whole summary itself.
  await db
    .update(fileVersions)
    .set({ ifcSummary: sql`jsonb_set(${fileVersions.ifcSummary}, '{source,geometry}', ${JSON.stringify(quality)}::jsonb)` })
    .where(and(eq(fileVersions.id, versionId), sql`${fileVersions.ifcSummary} ? 'source'`));
}

export async function geometryRoutes(api: FastifyInstance, deps: AppDeps) {
  const { db, storage } = deps;
  api.get<{ Params: { pid: string; vid: string } }>("/projects/:pid/versions/:vid/geometry", async (req): Promise<ModelGeometryDto> => {
    const v = await ifcVersion(db, req.params.pid, req.params.vid, req.user!);
    const none: ModelGeometryDto = { versionId: v.version.id, quality: null, elements: {} };
    const classify = geometryClassifier(v.file.name);
    // IFC uploads, and models of a module that is off or cannot tell: nothing is marked.
    if (!classify || !v.version.ifcSummary?.source || v.version.derivativeStatus !== "ready") return none;
    let index: ModelIndex;
    try {
      ({ index } = await versionModelIndex({ db, storage, queue: deps.jobs }, v, { detail: true }));
    } catch (err) {
      // The index is being built (409) or could not be: the viewer shows the model unmarked, and asks again later.
      if (err instanceof HttpError && (err.status === 409 || err.status === 422)) return none;
      throw err;
    }
    const { quality, elements } = countGeometry(index, classify);
    if (quality.exact + quality.approximate + quality.hidden === 0) return none;
    await storeGeometry(db, v.version.id, v.version.ifcSummary, quality);
    return { versionId: v.version.id, quality, elements: Object.fromEntries(elements) };
  });
}
