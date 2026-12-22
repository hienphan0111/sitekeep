import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { BoqSettings } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import type { AuthUser } from "../../core/security/access.js";
import { boqLinks } from "../../db/schema.js";
import { consultCli } from "../../modules/documents/cli-access.js";
import { requireModule } from "../../projects/modules.js";
import { configuration, costReport, linkReport, quantitiesOnly, revision, saveBook, selection, toLink } from "../boq.js";
import { readChange, roster } from "../design-changes.js";
import { context } from "./coordination.js";

export async function boqRoutes(api:FastifyInstance,deps:AppDeps) {
  const {db}=deps;
  const path="/projects/:pid/boq";
  type Project={pid:string};
  type FileRoute={Params:Project & {file:string}};
  type ChangeRoute={Params:Project & {change:string}};
  const uuid=z.string().uuid();
  async function access(pid:string,user:AuthUser) {
    const ctx=await context(db,pid,user);
    requireModule(ctx.a,"coordination");
    return ctx;
  }

  api.get<FileRoute>(path+"/settings/:file",async(req,reply):Promise<BoqSettings>=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await access(req.params.pid,req.user!);
    const config=await configuration(db,ctx,uuid.parse(req.params.file));
    const admin=ctx.a.isProjectAdmin;
    return {...config,admin,members:admin ? [...(await roster(db,ctx)).values()] : []};
  });
  api.put<FileRoute>(path+"/settings/:file",async req=>{
    const ctx=await access(req.params.pid,req.user!);
    return saveBook(db,ctx,uuid.parse(req.params.file),req.body);
  });
  api.get<{Params:Project}>(path+"/report",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await access(req.params.pid,req.user!);
    return (await costReport(deps,ctx,selection.parse(req.query))).report;
  });
  api.get<ChangeRoute>(path+"/changes/:change/links",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await access(req.params.pid,req.user!);
    const {row}=await readChange(db,ctx,uuid.parse(req.params.change));
    await configuration(db,ctx,row.fileId);
    const links=await db.select().from(boqLinks).where(eq(boqLinks.changeId,row.id)).orderBy(desc(boqLinks.revision));
    return links.map(toLink);
  });
  api.post<ChangeRoute>(path+"/changes/:change/link",async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const ctx=await access(req.params.pid,req.user!);
    const body=z.object({revision}).strict().parse(req.body);
    return linkReport(deps,ctx,uuid.parse(req.params.change),body.revision);
  });

  api.post<{Params:Project & {to:string;from:string;scope:string}}>(
    path+"/review/:to/:from/:scope/analyze",async(req,reply)=>{
      reply.header("Cache-Control","private, no-store");
      const {pid,to,from,scope}=req.params;
      const ctx=await access(pid,req.user!);
      const {provider,confirmation}=z.object({
        provider:z.enum(["codex","claude"]),confirmation:z.string().max(128).optional(),
      }).strict().parse(req.body);
      const query=selection.parse({to,from:from==="single" ? undefined : from,changeId:scope==="all" ? undefined : scope});
      const {report,latest}=await costReport(deps,ctx,query);
      if (ctx.tree.fileClass(latest.file).restrictOutbound) return {state:"blocked"};
      const question="Rà soát khối lượng IFC theo từng đơn vị. Chỉ ra thiếu dữ liệu, biến động cần kiểm tra và cách đối chiếu trên mô hình. Số lượng theo mã có thể chưa bao phủ toàn mô hình. Diện tích là một mặt lưới, chiều dài theo trục hoặc đường quét. Không cộng khác đơn vị, không suy đoán chi phí hay kết luận nghiệm thu.";
      const snippet=JSON.stringify({scope:report.change ? "selected" : "file",
        before:report.before && quantitiesOnly(report.before),after:quantitiesOnly(report.after)});
      return consultCli(db,req,ctx.a,provider,question,[{
        id:[to,from,scope,report.revision].join("/"),folderId:latest.file.folderId,securityClass:latest.file.securityClass,
        currentVersion:latest.version.version,snippet,
      }],confirmation,{task:"report",previous:[]});
    });
}
