// Windows receiver. The secret and the age identity arrive on stdin from the DPAPI wrapper.
import {spawn} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {createReadStream,createWriteStream,constants} from "node:fs";
import {copyFile,link,lstat,rm,statfs} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {pipeline} from "node:stream/promises";
import {pathToFileURL} from "node:url";
import {maintainCopies} from "./retention.mjs";

async function check(path, meta, opts) {
  const st = await lstat(path);
  if (!st.isFile() || st.size !== meta.bytes) throw Error("damaged");
  const hash=createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if(hash.digest("hex")!==meta.sha256) throw Error("damaged");
  // Authenticate the whole archive, discarding decrypted bytes without writing plaintext.
  const ok = await new Promise(resolve=>{
    const child=spawn(opts.age,["-d","-i","-",path],{windowsHide:true,stdio:["pipe","ignore","ignore"]});
    child.on("error",()=>resolve(false));
    child.stdin.on("error",()=>resolve(false));
    child.on("close",code=>resolve(code===0));
    child.stdin.end(opts.identity.trim()+"\n");
  });
  if(!ok) throw Error("identity");
}

export async function receive(opts) {
  const {origin,folder,token,request=fetch}=opts;
  if(!/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/i.test(origin) || !isAbsolute(folder) || !/^[a-f0-9]{64}$/.test(token)) throw Error("config");
  const url=origin+"/api/v1/backup-transfer";
  const headers={Authorization:"Backup "+token};
  async function api(path="",payload) {
    const init={redirect:"error",headers,signal:AbortSignal.timeout(path ? 12*3600000 : 60000)};
    if(payload) Object.assign(init,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const r=await request(url+path,init);
    if(r.status!==200) throw Error("HTTP "+r.status);
    return r;
  }
  const meta=await (await api()).json();
  const {id,bytes,sha256}=meta;
  if(!/^\d{8}T\d{6}Z$/.test(id) || !Number.isSafeInteger(bytes) || bytes<1 || !/^[a-f0-9]{64}$/.test(sha256)) throw Error("metadata");
  const final=join(folder,"nni-"+id+".tar.age");
  const exists=await lstat(final).catch(e=>{if(e.code!=="ENOENT") throw e;});
  if(!exists) {
    const disk=await statfs(folder);
    if(disk.bavail*disk.bsize < bytes+256*1024**2) throw Error("space");
    const temp=join(folder,".nni-"+randomUUID()+".partial");
    try {
      const r=await api("/"+id);
      let total=0;
      await pipeline(r.body,async function*(source) {
        for await (const block of source) {
          total+=block.length;
          if (total>bytes) throw Error("damaged");
          yield block;
        }
      },createWriteStream(temp,{flags:"wx",mode:0o600}));
      await check(temp,meta,opts);
      // Publish without replacing any existing archive. Some NAS do not support hard links.
      try { await link(temp,final); }
      catch(e) {
        if(!["EPERM","EINVAL","ENOTSUP","ENOSYS","EXDEV","EACCES","UNKNOWN"].includes(e.code)) throw e;
        await copyFile(temp,final,constants.COPYFILE_EXCL);
        await check(final,meta,opts);
      }
    } finally {
      await rm(temp,{force:true});
    }
  } else {
    await check(final,meta,opts);
  }
  const ack=await (await api("",{id,sha256})).json();
  if(ack.ok!==true) throw Error("ack");
  const retention=opts.controlDir ? await maintainCopies(opts,{id,bytes,sha256}) : undefined;
  return {id,bytes,sha256,retention};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    let input="";
    process.stdin.setEncoding("utf8");
    for await(const piece of process.stdin) input+=piece;
    const opts=JSON.parse(input.replace(/^\uFEFF/,""));
    const ok=await receive(opts);
    console.log(JSON.stringify({ok:true,...ok}));
  } catch(e) {
    const error=String(e.code || e.message || "");
    console.log(JSON.stringify({ok:false,error:/^(HTTP \d{3}|[A-Z_]+|damaged|identity|metadata|space|config|ack)$/.test(error)?error:"transfer"}));
    process.exitCode=1;
  }
}
