import { asc, count, eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { notFound } from "../core/platform/http.js";
import { files, fileVersions, projects, projectStorageLimits } from "../db/schema.js";
import { msg } from "../i18n/index.js";

const path = "/admin/storage/projects";
const limitInput = z.strictObject({ limitBytes: z.number().int().positive().nullable() });

export function storageProjectRoutes(api: FastifyInstance, { db }: AppDeps, requireAdmin: (req: FastifyRequest) => void) {
  api.get(path, async (req, reply) => {
    requireAdmin(req);
    reply.header("Cache-Control", "no-store");
    // Logical bytes include all versions and trashed files until permanent purge.
    const rows = await db.select({
      id: projects.id,
      name: projects.name,
      bytes: sql`coalesce(sum(${fileVersions.size}), 0)`.mapWith(Number),
      versions: count(fileVersions.id),
      limitBytes: projectStorageLimits.limitBytes,
    }).from(projects)
      .leftJoin(projectStorageLimits, eq(projectStorageLimits.projectId, projects.id))
      .leftJoin(files, eq(files.projectId, projects.id))
      .leftJoin(fileVersions, eq(fileVersions.fileId, files.id))
      .groupBy(projects.id, projectStorageLimits.limitBytes)
      .orderBy(asc(projects.name), asc(projects.id));
    return { projects: rows };
  });

  api.put(path + "/:projectId", async (req) => {
    requireAdmin(req);
    const { projectId } = z.object({ projectId: z.uuid() }).parse(req.params);
    const { limitBytes } = limitInput.parse(req.body);
    await db.transaction(async (tx) => {
      const [project] = await tx.select({ id: projects.id }).from(projects)
        .where(eq(projects.id, projectId)).for("no key update");
      if (!project) throw notFound(msg("errors:entities.project"));
      const match = eq(projectStorageLimits.projectId, projectId);
      const [current] = await tx.select().from(projectStorageLimits).where(match);
      const previousLimitBytes = current?.limitBytes ?? null;
      if (previousLimitBytes === limitBytes) return;
      // Lowering a limit never deletes existing versions or prevents reads.
      if (limitBytes === null) await tx.delete(projectStorageLimits).where(match);
      else await tx.insert(projectStorageLimits).values({ projectId, limitBytes })
        .onConflictDoUpdate({ target: projectStorageLimits.projectId, set: { limitBytes } });
      await audit(tx, {
        projectId, userId: req.user!.id, action: "project.storage_limit_changed",
        targetType: "project", targetId: projectId, details: { previousLimitBytes, limitBytes },
      });
    });
    return { ok: true };
  });
}
