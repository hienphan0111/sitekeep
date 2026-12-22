import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { forbidden, notFound } from "../core/platform/http.js";
import { viaOutsideConnection } from "../core/security/security-classes.js";
import type { Db } from "../db/index.js";
import { estimateBooks, files, fileVersions } from "../db/schema.js";
import { msg } from "../i18n/index.js";
import { canDownloadFile } from "../modules/documents/files.js";
import { requireModule } from "../projects/modules.js";
import type { Ctx } from "./routes/coordination.js";

/** The project context checks membership. Quotation access never depends on an IFC or BOQ readers. */
export async function estimateAccess(db:Db,ctx:Ctx):Promise<{admin:boolean;editor:boolean}> {
  requireModule(ctx.a,"coordination");
  const admin=ctx.a.isProjectAdmin;
  if (viaOutsideConnection(ctx.a)) throw forbidden();
  if (!admin) {
    const [book]=await db.select({editors:estimateBooks.editors}).from(estimateBooks)
      .where(eq(estimateBooks.projectId,ctx.a.project.id));
    if (!book?.editors.includes(ctx.a.user.id)) throw forbidden();
  }
  return {admin,editor:true};
}

export function isQuoteName(name:string) {
  return /\.(?:pdf|xlsx?)$/i.test(name);
}

export function quoteInfo(file:typeof files.$inferSelect,version:Pick<typeof fileVersions.$inferSelect,"id"|"version"|"uploadedAt">) {
  return {fileId:file.id,folderId:file.folderId,fileName:file.name,versionId:version.id,
    version:version.version,uploadedAt:version.uploadedAt.toISOString()};
}

/** Only live files in this project's managed archive, including historical source versions. */
export async function visibleQuotes(db:Db,ctx:Ctx,ids?:string[]) {
  await estimateAccess(db,ctx);
  const projectId=ctx.a.project.id;
  const [book]=await db.select({folderId:estimateBooks.quoteFolderId}).from(estimateBooks)
    .where(eq(estimateBooks.projectId,projectId));
  if (!book?.folderId || !ctx.tree.byId.has(book.folderId)) return [];
  const rows=await db.select({file:files,version:{id:fileVersions.id,version:fileVersions.version,uploadedAt:fileVersions.uploadedAt}}).from(files)
    .innerJoin(fileVersions,eq(files.id,fileVersions.fileId))
    .where(and(eq(files.projectId,projectId),eq(files.folderId,book.folderId),isNull(files.deletedAt),
      ids ? inArray(fileVersions.id,ids) : undefined))
    .orderBy(desc(fileVersions.uploadedAt),desc(fileVersions.version));
  return rows.filter(({file})=>isQuoteName(file.name) && canDownloadFile(ctx.tree,ctx.a,file))
    .map(({file,version})=>quoteInfo(file,version));
}

export async function requireQuoteVersions(db:Db,ctx:Ctx,versionIds:string[]):Promise<void> {
  const ids=[...new Set(versionIds)];
  if (ids.length && (await visibleQuotes(db,ctx,ids)).length!==ids.length) throw notFound(msg("documents:entities.file"));
}
