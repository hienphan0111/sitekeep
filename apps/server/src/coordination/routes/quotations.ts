import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { validateName } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { audit } from "../../core/platform/audit.js";
import { HttpError, badRequest, conflict, forbidden, notFound } from "../../core/platform/http.js";
import { FolderTree, requireAction } from "../../core/security/access.js";
import type { Db } from "../../db/index.js";
import { estimateBooks, files, fileVersions, folders, projects } from "../../db/schema.js";
import { extractPdfText, PdfReadError } from "../../docintel/extract.js";
import { addVersion, afterVersionAdded } from "../../files/new-version.js";
import { msg, requestLanguage } from "../../i18n/index.js";
import { effectiveDefinitions } from "../../modules/documents/attributes.js";
import { requireDownload } from "../../modules/documents/files.js";
import { cleanFileName } from "../../modules/documents/mapper.js";
import { standardForFolder } from "../../modules/documents/naming-routes.js";
import { scannedPages, searchOcrEnabled, searchOcrLimits } from "../../previews/search-ocr.js";
import { OCR_MAX_PAGES, ocrPdfPages } from "../../sheets/ocr.js";
import { loadSheetSettings } from "../../sheets/service.js";
import { assertDirectWriteAllowed } from "../../workflow/service.js";
import { estimateAccess, isQuoteName, quoteInfo, visibleQuotes } from "../quotation-access.js";
import { context, type Ctx } from "./coordination.js";

const MAX_BYTES = 25 * 1024 * 1024;
let readingScan=false;
const invalid = () => badRequest(msg("coordination:quotes.invalid"));
const occupied = () => conflict(msg("coordination:quotes.occupied"));

// File signatures only. The importer's preview separately checks the rows before saving prices.
function matchesType(name:string, bytes:Buffer) {
  if (/\.pdf$/i.test(name)) return bytes.subarray(0,5).toString("ascii")==="%PDF-";
  if (/\.xlsx$/i.test(name)) return bytes.length>4 && bytes.readUInt32LE(0)===0x04034b50 &&
    bytes.includes("[Content_Types].xml") && bytes.includes("xl/workbook.xml");
  return bytes.subarray(0,8).equals(Buffer.from("d0cf11e0a1b11ae1","hex")) &&
    (bytes.includes("Workbook",0,"utf16le") || bytes.includes("Book",0,"utf16le"));
}

async function readQuote(req:FastifyRequest,cap=MAX_BYTES) {
  if (!req.isMultipart()) throw badRequest(msg("documents:errors.multipartExpected"));
  let input:{name:string;bytes:Buffer}|undefined;
  for await (const part of req.parts({limits:{files:1,fields:0,fileSize:Math.min(cap,MAX_BYTES)}})) {
    if (part.type!=="file") throw invalid();
    const name=cleanFileName(part.filename);
    if (input || part.fieldname!=="file" || !name || name.length>255 || !isQuoteName(name) ||
        name!==part.filename.trim().normalize("NFC")) {
      part.file.resume();
      throw invalid();
    }
    const bytes=await part.toBuffer();
    if (part.file.truncated || !matchesType(name,bytes)) throw invalid();
    input={name,bytes};
  }
  if (!input) throw badRequest(msg("documents:errors.noFile"));
  return input;
}

/**
 * Bind the managed archive only once. Never convert an existing directory of project documents
 * into a private archive. Its id, not its name, continues restricting access after a rename.
 * The caller holds the project row lock for both first use and later uploads.
 */
async function archive(db:Db,ctx:Ctx) {
  const {tree,a}=ctx;
  const projectId=a.project.id;
  const root=tree.children.get(null)?.[0];
  if (!root) throw occupied();
  const parent=tree.children.get(root.id)?.find(f=>f.name==="Dự toán");
  const existing=parent && tree.children.get(parent.id)?.find(f=>f.name==="Báo giá");
  const bound=tree.wip.quotations?.folderId;
  if (bound) {
    if (existing?.id!==bound) throw occupied();
    return {tree,folderId:bound};
  }
  async function create(parentId:string,name:string) {
    const [row]=await db.insert(folders).values({projectId,parentId,name,createdBy:a.user.id}).returning();
    await audit(db,{projectId,userId:a.user.id,action:"folder.created",targetType:"folder",
      targetId:row!.id,details:{parentId,name,via:"quotations"}});
    return row!.id;
  }
  if (parent && !a.isProjectAdmin) requireAction(tree,a,parent.id,"manage");
  if (existing) {
    if (!a.isProjectAdmin || tree.grants.some(g=>g.folderId===existing.id)) throw occupied();
    const documents=await db.select({id:files.id}).from(files).where(eq(files.folderId,existing.id)).limit(1);
    const children=await db.select({id:folders.id}).from(folders).where(eq(folders.parentId,existing.id)).limit(1);
    if (documents.length || children.length) throw occupied();
  }
  const parentId=parent?.id ?? await create(root.id,"Dự toán");
  const folderId=existing?.id ?? await create(parentId,"Báo giá");
  await db.insert(estimateBooks).values({projectId,quoteFolderId:folderId})
    .onConflictDoUpdate({target:estimateBooks.projectId,set:{quoteFolderId:folderId}});
  return {tree:await FolderTree.load(db,projectId),folderId};
}

export async function quotationRoutes(api:FastifyInstance,deps:AppDeps) {
  const {db,storage,jobs}=deps;
  const path="/projects/:pid/estimates/quotes";
  type Project={Params:{pid:string}};

  api.get<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    return visibleQuotes(db,await context(db,req.params.pid,req.user!));
  });

  // The same local worker as document search. No new OCR provider, no outbound request,
  // no durable copy of the text. Each word's baseline is measured in PDF points from the top.
  api.post<{Params:{pid:string;version:string}}>(path+"/:version/ocr",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const {pid,version}=req.params;
    const ctx=await context(db,pid,req.user!);
    const [quote]=await visibleQuotes(db,ctx,[z.string().uuid().parse(version)]);
    if (!quote) throw notFound(msg("documents:entities.file"));
    if (!/\.pdf$/i.test(quote.fileName)) throw invalid();
    if (!(await searchOcrEnabled(db)) || !(await loadSheetSettings(db,pid)).ocr) throw forbidden();
    const limits=searchOcrLimits();
    const cap=Math.min(4,OCR_MAX_PAGES,limits.pages);
    const {pages}=z.object({pages:z.array(z.number().int().min(1).max(200)).min(1).max(cap)}).strict().parse(req.body);
    const [source]=await db.select({key:fileVersions.storageKey,size:fileVersions.size}).from(fileVersions)
      .where(and(eq(fileVersions.id,version),eq(fileVersions.fileId,quote.fileId)));
    if (!source || source.size>Math.min(MAX_BYTES,limits.megabytes*1024*1024)) throw invalid();
    if (readingScan) throw new HttpError(429,"rate_limited",msg("auth:errors.tooManyAttempts",{seconds:5}));
    readingScan=true;
    try {
      const deadline=Date.now()+Math.min(40,limits.seconds)*1000;
      const output=await storage.withLocalCopy(source.key,async filePath=>{
        const parsed=await extractPdfText({filePath},{maxPages:Math.max(...pages),timeoutMs:10000});
        const scans=scannedPages(parsed).filter(n=>pages.includes(n));
        if (!scans.length || Date.now()>=deadline) return [];
        const box={x0:0,y0:0,x1:1,y1:1};
        const results=await ocrPdfPages(filePath,scans.map(n=>({n,box})),undefined,{maxPages:cap,deadline,quotation:true});
        return [...results].map(([page,result])=>({page,items:result.items.map(i=>({
          str:i.s,x:i.x,y:i.y,width:i.w,height:i.h,
        }))}));
      });
      // Recheck access before handing over the result of a potentially long read.
      if (!(await visibleQuotes(db,await context(db,pid,req.user!),[version])).length)
        throw notFound(msg("documents:entities.file"));
      await audit(db,{projectId:pid,userId:ctx.a.user.id,action:"estimate.quote.ocr",
        targetType:"file_version",targetId:version,details:{pages:output.map(p=>p.page)}});
      return {pages:output};
    } catch (err) {
      if (err instanceof PdfReadError) throw badRequest(err.msg);
      throw err;
    } finally {readingScan=false;}
  });

  api.post<Project>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const projectId=req.params.pid;
    const lang=requestLanguage(req);
    await estimateAccess(db,await context(db,projectId,req.user!));
    const {name,bytes}=await readQuote(req,deps.maxUploadBytes);
    const obj=await storage.putBytes(bytes,"projects/"+projectId+"/files");
    let retained=false;
    try {
      const {a,added,duplicate}=await db.transaction(async tx=>{
        await tx.select({id:projects.id}).from(projects).where(eq(projects.id,projectId)).for("update");
        // Permissions may have changed while the file was being uploaded.
        const ctx=await context(tx,projectId,req.user!);
        const {a}=ctx;
        await estimateAccess(tx,ctx);
        const {tree,folderId}=await archive(tx,ctx);
        requireAction(tree,a,folderId,"upload");
        await assertDirectWriteAllowed(tx,tree,folderId);
        const standard=await standardForFolder(tx,tree,folderId);
        if (standard) {
          const {errors}=validateName(standard,name,lang);
          if (errors.length) throw badRequest(errors.join(" "));
        }
        const [current]=await tx.select({file:files,version:fileVersions}).from(files)
          .innerJoin(fileVersions,and(eq(files.id,fileVersions.fileId),eq(files.currentVersion,fileVersions.version)))
          .where(and(eq(files.projectId,projectId),eq(files.folderId,folderId),eq(files.name,name),isNull(files.deletedAt)));
        if (current) {
          requireDownload(tree,a,current.file);
          if (current.version.sha256===obj.sha256) return {a,added:current,duplicate:true};
        }
        // Estimate editors may add a quotation version regardless of the previous uploader.
        // Ordinary document permissions still withhold move, rename, delete and grant management.
        const defs=await effectiveDefinitions(tx,tree,folderId);
        const added=await addVersion(tx,a,folderId,name,obj,null,{},true,defs,
          {lang,expectedVersionId:current?.version.id ?? "new"});
        requireDownload(tree,a,added.file);
        return {a,added,duplicate:false};
      });
      retained=!duplicate;
      if (retained) await afterVersionAdded(db,jobs,a,added,{via:"quotations"});
      return quoteInfo(added.file,added.version);
    } finally {
      if (!retained) await storage.remove(obj.key);
    }
  });
}
