import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { link, lstat, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { conflict, HttpError } from "../core/platform/http.js";
import { msg } from "../i18n/index.js";

const snapshotId = z.string().regex(/^\d{8}T\d{6}Z$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const size = z.number().int().nonnegative();
const job = z.object({
  id: z.uuid(), action: z.enum(["snapshot","verify","restore"]), snapshot: snapshotId.nullable(),
  state: z.enum(["running","succeeded","failed"]),
  error: z.enum(["snapshot_failed","verify_failed","restore_failed","low_space","recovery_exists","interrupted"]).optional(),
});
const status = z.object({
  updatedAt: size, totalBytes: size, freeBytes: size,
  snapshots: z.array(z.object({
    id: snapshotId, dbBytes: size, fileBytes: size, verified: z.boolean(), restored: z.boolean(),
  })).max(365),
  job: job.nullable(),
});
const command = z.discriminatedUnion("action", [
  z.strictObject({ action:z.literal("snapshot"), snapshot:z.null() }),
  z.strictObject({ action:z.literal("verify"), snapshot:snapshotId }),
  z.strictObject({ action:z.literal("restore"), snapshot:snapshotId, confirm:snapshotId }),
]).refine(p => p.action !== "restore" || p.confirm === p.snapshot);
const artifact = z.object({ id:snapshotId, bytes:size.positive(), sha256:sha });
const receipt = z.strictObject({ id:snapshotId, sha256:sha });
const now = () => Math.floor(Date.now()/1000);
const noSnapshot = () => new HttpError(404,"backup_missing",msg("admin:errors.backupMissing"));
const unavailable = () => new HttpError(503,"backup_unavailable",msg("admin:errors.backupUnavailable"));
const busy = () => conflict(msg("admin:errors.backupBusy"));

async function smallFile(path: string, limit: number) {
  try {
    const st = await lstat(path);
    if (st.isFile() && st.size <= limit) return await readFile(path,"utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return "";
}

async function metadata<T>(path: string, schema: z.ZodType<T>) {
  const raw = await smallFile(path, 128 * 1024);
  if (!raw) return null;
  try {
    return schema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

async function view(deps: AppDeps) {
  const root = deps.backupControl;
  const data = root && await metadata(join(root,"status.json"), status);
  const enabled = !!root;
  const driver = deps.storage.driver;
  const portable = root ? await metadata(join(root,"portable.json"),artifact) : null;
  const ack = root ? await metadata(join(root,"inbox","received.json"),receipt.extend({at:size})) : null;
  const offsiteAt = ack?.at ?? null;
  if (!root || !data) return {
    driver, enabled, updatedAt:0, totalBytes:0, freeBytes:0, snapshots:[], job:null, stale:true,
    portable, offsite:false, offsiteAt,
  };
  const snapshots = data.snapshots.sort((a,b) => b.id.localeCompare(a.id));
  const offsite = !!ack && ack.id === portable?.id && ack.sha256 === portable.sha256 &&
    ack.id === snapshots[0]?.id && ack.at <= now() && now() - ack.at <= 30 * 3600;
  const stale = now() - data.updatedAt > 180 || data.updatedAt > now() + 60 || data.freeBytes > data.totalBytes;
  const pending = await smallFile(join(root,"inbox","request"), 128);
  const fields = /^([a-f0-9-]{36}) (snapshot|verify|restore) (-|\d{8}T\d{6}Z)\n$/.exec(pending);
  // The worker retains the mailbox entry until its result is published.
  const current = fields && fields[1] !== data.job?.id
    ? {id:fields[1],action:fields[2],snapshot:fields[3] === "-" ? null : fields[3],state:"queued"}
    : data.job;
  return {...data, driver, enabled, snapshots, job:current, stale, portable, offsite, offsiteAt};
}

function requireReceiver(req: FastifyRequest, expected?: string) {
  const presented = /^Backup ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
  if (!presented || !expected || !sha.safeParse(expected).success ||
      !timingSafeEqual(createHash("sha256").update(presented[1]!).digest(),Buffer.from(expected,"hex"))) {
    throw new HttpError(401,"unauthorized",msg("errors:unauthorized"));
  }
}

export function storageBackupRoutes(api:FastifyInstance, deps:AppDeps, requireAdmin:(req:FastifyRequest)=>void) {
  const root = deps.backupControl;
  const url = "/admin/storage/backups";
  api.get(url,async(req, reply)=>{
    requireAdmin(req);
    reply.header("Cache-Control","no-store");
    return view(deps);
  });

  api.post(url,async(req, reply)=>{
    requireAdmin(req);
    const {action,snapshot} = command.parse(req.body);
    const state = await view(deps);
    if (!root || state.stale) throw unavailable();
    if (state.job?.state === "queued" || state.job?.state === "running") throw busy();
    if (snapshot && !state.snapshots.some(s=>s.id === snapshot)) throw noSnapshot();
    if (action === "restore" && state.snapshots.some(s=>s.restored)) throw conflict(msg("admin:errors.backupRecovery"));
    const id = randomUUID();
    const temp = join(root,"inbox",id);
    // The audit records intent before dispatch. link(2) does not replace another admin's request.
    try {
      await writeFile(temp,id+" "+action+" "+(snapshot ?? "-")+"\n",{flag:"wx",mode:0o644});
      await audit(deps.db,{ userId:req.user!.id, action:"storage."+action+"_requested",
        targetType:"backup", targetId:id, details:{snapshot} });
      await link(temp,join(root,"inbox","request"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw busy();
      throw e;
    } finally {
      await rm(temp,{force:true});
    }
    return reply.code(202).send({ok:true,id});
  });

  // Only a derived, already encrypted age archive is mounted here. No raw dump or private key.
  async function latest() {
    const file = root && await metadata(join(root,"portable.json"),artifact);
    if (!file) throw noSnapshot();
    return file;
  }
  async function download(req:FastifyRequest, reply:FastifyReply) {
    const file = await latest();
    if (!root || (req.params as {id:string}).id !== file.id) throw noSnapshot();
    const handle = await open(join(root,"exports",file.id+".tar.age"),"r").catch(()=>{ throw noSnapshot(); });
    try {
      const st = await handle.stat();
      if (!st.isFile() || st.size !== file.bytes) throw unavailable();
      reply.header("Cache-Control","no-store").header("Content-Length",file.bytes)
        .header("Content-Disposition",'attachment; filename="nni-'+file.id+'.tar.age"')
        .type("application/octet-stream");
      return reply.send(handle.createReadStream());
    } catch (e) {
      await handle.close();
      throw e;
    }
  }
  api.get("/admin/storage/portable/:id",async(req,reply)=>{
    requireAdmin(req);
    const file = await latest();
    if ((req.params as {id:string}).id !== file.id) throw noSnapshot();
    await audit(deps.db,{userId:req.user!.id,action:"storage.encrypted_download",targetType:"backup",details:{snapshot:file.id}});
    return download(req,reply);
  });
  // The receiver secret grants no application access. The browser session is insufficient here.
  const transfer = "/backup-transfer";
  const receiver = (req:FastifyRequest,reply:FastifyReply)=>{
    reply.header("Cache-Control","no-store");
    requireReceiver(req,deps.backupPullHash);
  };
  api.get(transfer,{config:{public:true}},async(req,reply)=>{
    receiver(req,reply);
    return latest();
  });
  api.get(transfer+"/:id",{config:{public:true}},async(req,reply)=>{
    receiver(req,reply);
    return download(req,reply);
  });
  api.post(transfer,{config:{public:true}},async(req,reply)=>{
    receiver(req,reply);
    const ack = receipt.parse(req.body);
    const file = await latest();
    if (!root || ack.id !== file.id || ack.sha256 !== file.sha256) throw conflict(msg("admin:errors.backupMissing"));
    const temp = join(root,"inbox",randomUUID());
    try {
      await writeFile(temp,JSON.stringify({...ack,at:now()}),{flag:"wx",mode:0o600});
      await rename(temp,join(root,"inbox","received.json"));
    } finally {
      await rm(temp,{force:true});
    }
    return {ok:true};
  });
}
