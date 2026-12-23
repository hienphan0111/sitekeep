// Called only after a verified download and the VPS acknowledgement. The ledger
// lives in the Windows profile, outside the user-selected folder. Never infer
// ownership by scanning a drive or matching a filename pattern alone.
import {createHash,randomUUID} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,readFile,realpath,rename,unlink,writeFile} from "node:fs/promises";
import {join} from "node:path";

function timestamp(id) {
  if (typeof id !== "string" || !/^\d{8}T\d{6}Z$/.test(id)) return NaN;
  const iso=id.replace(/^(....)(..)(..)T(..)(..)(..)Z$/,"$1-$2-$3T$4:$5:$6Z");
  const ms=Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString()===iso.replace("Z",".000Z") ? ms : NaN;
}

function valid(entry) {
  return entry && Number.isFinite(timestamp(entry.id)) && Number.isSafeInteger(entry.bytes) &&
    entry.bytes>0 && typeof entry.sha256==="string" && /^[0-9a-f]{64}$/.test(entry.sha256);
}
async function matches(path,entry) {
  const st=await lstat(path);
  if (!st.isFile() || st.nlink!==1 || st.size!==entry.bytes) return false;
  const digest=createHash("sha256");
  for await(const chunk of createReadStream(path)) digest.update(chunk);
  const end=await lstat(path);
  return digest.digest("hex")===entry.sha256 && end.isFile() && end.nlink===1 && end.ino===st.ino &&
    end.ctimeMs===st.ctimeMs && end.size===st.size;
}

export async function maintainCopies({folder,controlDir,origin},latest) {
  const result={removed:0,failed:false};
  try {
    const current=timestamp(latest.id);
    if (!valid(latest) || current>Date.now()+300000) throw Error("bad timestamp");
    const target=await realpath(folder);
    const settings=async()=>{
      const config=JSON.parse((await readFile(join(controlDir,"settings.json"),"utf8")).replace(/^\uFEFF/,""));
      if (config.folder!==folder || await realpath(folder)!==target) throw Error("destination changed");
      const d=config.retentionDays ?? null;
      if (d!==null && (!Number.isInteger(d) || d<1 || d>3650)) throw Error("invalid policy");
      return d;
    };
    const days=await settings();
    const key=createHash("sha256").update(JSON.stringify([origin,target])).digest("hex");
    const ledger=join(controlDir,"copies-"+key+".json");
    const path=entry=>join(target,"nni-"+entry.id+".tar.age");
    const previous=await readFile(ledger,"utf8").catch(e=>{if(e.code==="ENOENT") return "[]"; throw e;});
    const entries=JSON.parse(previous);
    if (!Array.isArray(entries) || !entries.every(valid)) throw Error("invalid ledger");
    const byId=new Map(entries.map(e=>[e.id,e]));
    if(byId.size!==entries.length || (byId.has(latest.id) && byId.get(latest.id).sha256!==latest.sha256))
      throw Error("conflicting history");
    byId.set(latest.id,{id:latest.id,bytes:latest.bytes,sha256:latest.sha256});
    const sorted=Array.from(byId.values()).sort((a,b)=>b.id.localeCompare(a.id));
    if (sorted[0].id!==latest.id) throw Error("older receiver state");
    const save=async()=>{
      const temp=ledger+"."+randomUUID()+".tmp";
      await writeFile(temp,JSON.stringify(Array.from(byId.values())),{flag:"wx",mode:0o600});
      try { await rename(temp,ledger); }
      finally { await unlink(temp).catch(()=>{}); }
    };
    // Persist the new receipt even if cleanup later fails. A broken ledger
    // blocks deletion until the Windows owner can inspect it.
    if(!entries.some(e=>e.id===latest.id)) await save();
    if(days===null || sorted.length<=3) return result;
    // Use the latest acknowledged UTC snapshot as the reference so a PC with
    // an incorrect clock cannot advance the expiry window.
    const cutoff=current-days*86400000;
    const expired=sorted.slice(3).filter(e=>timestamp(e.id)<cutoff);
    if(!expired.length) return result;
    for(const entry of sorted.slice(0,3)) {
      if(!await matches(path(entry),entry)) throw Error("protected copy changed");
    }
    for(const entry of expired) {
      if(await settings()!==days) throw Error("policy changed");
      try {
        if(!await matches(path(entry),entry)) { result.failed=true; continue; }
        if(await settings()!==days) throw Error("policy changed");
        await unlink(path(entry));
        result.removed++;
        byId.delete(entry.id);
      } catch(e) {
        if(e.code==="ENOENT") byId.delete(entry.id);
        else result.failed=true;
      }
    }
    await save();
  } catch { result.failed=true; }
  return result;
}
