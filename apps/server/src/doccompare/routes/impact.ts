import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { IFC_DISCIPLINES, type ImpactSum, type ModelImpactDto } from "@sitekeep/shared";
import type { AppDeps } from "../../app/deps.js";
import { badRequest, HttpError } from "../../core/platform/http.js";
import { versionIndexes } from "../../db/schema.js";
import { msg } from "../../i18n/index.js";
import { loadComparePair } from "../../model/compare.js";
import { modelImpact } from "../../model/impact.js";
import { ensureUpgradeJob, preparing } from "../../model/service.js";
import { consultCli } from "../../modules/documents/cli-access.js";
import { requireModule } from "../../projects/modules.js";

const versions = z.object({
  from:z.string().uuid(), to:z.string().uuid(),
  discipline:z.union([z.literal("auto"),z.enum(IFC_DISCIPLINES)]).default("auto"),
});

function evidence(report:ModelImpactDto) {
  const summaries = report.totals.slice(0,8).map((g,i)=>{
    const delta=(key:"volume"|"area"|"length")=>{
      const count: keyof ImpactSum=`${key}Count`;
      return g.before[count]===g.before.count && g.after[count]===g.after.count ?
        Number((g.after[key]-g.before[key]).toFixed(4)) : null;
    };
    return { group:i+1, discipline:g.discipline, countDelta:g.after.count-g.before.count,
      volumeDeltaM3:delta("volume"), areaDeltaM2:delta("area"), lengthDeltaM:delta("length") };
  });
  const valid=report.rows.filter(r=>!r.ambiguous);
  const fields=new Set<string>();
  for (const r of valid) {
    if (fields.size>=12) break;
    for (const c of r.changes) {
      if (fields.size>=12) break;
      fields.add(c.prop.slice(0,80));
    }
  }
  const data={versions:[report.from.version,report.to.version], excludedIds:report.excludedIds,
    added:valid.filter(r=>r.kind==="added").length, removed:valid.filter(r=>r.kind==="removed").length,
    changed:valid.filter(r=>r.kind==="changed").length, shape:valid.filter(r=>r.geometry).length,
    placement:valid.filter(r=>r.placement).length, properties:valid.filter(r=>r.properties).length,
    geometryAvailable:report.geometryAvailable, sampleFields:[...fields], totalGroups:report.totals.length, sampleGroups:summaries};
  return JSON.stringify(data);
}

export async function impactPair(deps:AppDeps,pid:string,input:unknown,user:Parameters<typeof loadComparePair>[4]) {
  const {from,to,discipline}=versions.parse(input);
  if (from===to) throw badRequest(msg("doccompare:errors.impactVersions"));
  const pair=await loadComparePair(deps,pid,from,to,user);
  requireModule(pair.a.a,"coordination");
  if (pair.a.file.id!==pair.b.file.id || pair.a.version.version>=pair.b.version.version ||
      !/\.ifc$/i.test(pair.a.file.name)) throw badRequest(msg("doccompare:errors.impactVersions"));
  const pending:string[]=[];
  for (const [id,index] of [[from,pair.oldIdx],[to,pair.newIdx]] as const) {
    if (index.detailed && index.hasGeometry && index.hasMeasures && index.file.ambiguousGuids) continue;
    const [row]=await deps.db.select({createdAt:versionIndexes.createdAt}).from(versionIndexes).where(eq(versionIndexes.versionId,id));
    const upgrading=row && await ensureUpgradeJob(deps.db,deps.jobs,id,row.createdAt);
    if (upgrading) pending.push(id);
    else if (!index.file.ambiguousGuids) throw new HttpError(422,"index_failed",msg("model:errors.indexUpgradeFailed"));
  }
  if (pending.length) throw preparing(pending);
  return {pair,discipline};
}

export function impactRoutes(api:FastifyInstance,deps:AppDeps) {
  const path="/projects/:pid/compare/impact";
  async function run(pid:string,input:unknown,user:Parameters<typeof loadComparePair>[4]) {
    const {pair,discipline}=await impactPair(deps,pid,input,user);
    const report=modelImpact(pair,discipline==="auto" ? undefined : discipline);
    return {pair,report,discipline};
  }

  api.get<{Params:{pid:string}}>(path,async(req,reply)=>{
    reply.header("Cache-Control","private, no-store");
    return (await run(req.params.pid,req.query,req.user!)).report;
  });

  api.post<{Params:{pid:string;from:string;to:string;discipline:string}}>(
    path+"/:from/:to/:discipline/analyze",async(req,reply)=>{
      reply.header("Cache-Control","private, no-store");
      const {provider,confirmation}=z.object({
        provider:z.enum(["codex","claude"]),confirmation:z.string().max(128).optional(),
      }).parse(req.body);
      const {pair,report,discipline}=await run(req.params.pid,req.params,req.user!);
      if (pair.a.tree.fileClass(pair.a.file).restrictOutbound || pair.b.tree.fileClass(pair.b.file).restrictOutbound)
        return {state:"blocked"};
      const question="Đánh giá tác động thay đổi thiết kế giữa hai phiên bản IFC. Phân biệt số liệu với giả thuyết. Nêu bộ môn cần phối hợp, rủi ro và việc cần kiểm tra trước khi duyệt. Nhóm là bộ môn và tầng đã ẩn tên, chỉ trích tối đa 8 nhóm và 12 trường. Không cộng trùng các loại thay đổi. Giá trị null là thiếu dữ liệu. Không suy diễn chi phí hay kết luận tuân thủ.";
      return consultCli(deps.db,req,pair.a.a,provider,question,[{
        id:[report.from.versionId,report.to.versionId,discipline].join("/"),
        currentVersion:report.to.version,folderId:pair.a.file.folderId,securityClass:pair.a.file.securityClass,
        snippet:evidence(report),
      }],confirmation,{task:"report",previous:[]});
    });
}
