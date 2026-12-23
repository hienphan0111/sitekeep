// Disposable encrypted transfer round trip using the actual Linux exporter and Windows age receiver.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash,randomBytes} from "node:crypto";
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";

const age=process.env.NNI_AGE_BIN || "";
const root = mkdtempSync(join(tmpdir(),"nni-age-"));
const run = (cmd,args,opts={}) => execFileSync(cmd,args,{windowsHide:true,stdio:["pipe","pipe","pipe"],...opts});
const keygen=join(age,"age-keygen.exe");
const key=run(keygen,["-pq=false"]);
const recipient=run(keygen,["-y"],{input:key}).toString().trim();
const token=randomBytes(32).toString("hex");
const id="20260322T222222Z";
const script = resolve(fileURLToPath(new URL("./backup-export.sh",import.meta.url)));
try {
  assert(existsSync(script),"Missing export script");
  const result = run("docker",["run","--rm","--network","none","-e","NNI_AGE_RECIPIENT="+recipient,
    "-v",script+":/ops/export.sh:ro","nni-cde:backup-managed","sh","-ec",
    "mkdir -p /control /backups/"+id+"; cd /backups/"+id+
    "; echo test >db.dump; echo tar >storage.tar; sha256sum db.dump storage.tar >SHA256SUMS; sh /ops/export.sh "+id+
    "; cat /control/portable.json; cat /control/exports/"+id+".tar.age; echo corrupt >>db.dump; if sh /ops/export.sh "+id+"; then exit 1; fi"]);
  const end=result.indexOf(10);
  const meta=JSON.parse(result.subarray(0,end).toString());
  const bytes=result.subarray(end+1);
  assert.deepEqual(meta,{id,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});
  const {receive}=await import("./receive.mjs");
  let receipts=0;
  writeFileSync(join(root,"settings.json"),JSON.stringify({folder:root,retentionDays:90}));
  const opts={folder:root,controlDir:root,token,identity:key.toString(),age:join(age,"age.exe"), origin:"https://nni.invalid",
    request:async(url,init)=>{
      assert.equal(init.headers.Authorization,"Backup "+token);
      assert.equal(init.redirect,"error");
      if(init.method==="POST"){
        assert.deepEqual(JSON.parse(init.body),{id,sha256:meta.sha256});
        receipts++;
        return Response.json({ok:true});
      }
      if(url.endsWith("/"+id))return new Response(bytes);
      return Response.json(meta);
    }};
  await assert.rejects(receive({...opts,identity:run(keygen,["-pq=false"]).toString()}));
  assert.equal(receipts,0);
  const received=await receive(opts);
  assert.equal(received.id,id);
  assert.deepEqual(received.retention,{removed:0,failed:false});
  const file=join(root,"nni-"+id+".tar.age");
  assert.deepEqual(readFileSync(file),bytes);
  assert.equal((await receive(opts)).id,id);
  assert.equal(receipts,2);
  writeFileSync(file,"bad");
  await assert.rejects(receive(opts));
  assert.equal(receipts,2);
  assert.equal(readFileSync(file,"utf8"),"bad");
  console.log("PASS encrypted transfer, verified key, receipt, retry and corruption checks");
} finally {
  rmSync(root,{force:true,recursive:true});
}
