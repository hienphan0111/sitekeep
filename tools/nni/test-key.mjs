// Uses only disposable identities. Nothing is read from the installed pairing.
import {execFileSync,spawnSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const bin=process.env.NNI_AGE_BIN;
assert(bin,"Point NNI_AGE_BIN to the extracted age release directory.");
const opts={windowsHide:true,stdio:["pipe","pipe","pipe"]};
const generate=()=>execFileSync(join(bin,"age-keygen.exe"),["-pq=false"],opts).toString();
const identity=generate();
const passphrase="Mật khẩu thử "+randomBytes(18).toString("hex");
const folder=mkdtempSync(join(tmpdir(),"nni-key-"));
try {
  const path=join(folder,"Khóa thử.age");
  const script=fileURLToPath(new URL("key-action.mjs",import.meta.url));
  function run(mode,options={},expectSuccess=false) {
    const p=spawnSync(process.execPath,[script],{...opts,input:JSON.stringify({mode,path,identity,passphrase,bin,...options})});
    assert.equal(p.stderr.length,0,"No secret-bearing error output");
    assert.equal(p.status===0,expectSuccess);
    return JSON.parse(p.stdout).code;
  }
  assert.equal(run("Export",{passphrase:" "}),"invalid");
  assert(!existsSync(path));
  assert.equal(run("Export",{},true),"ok");
  const data=readFileSync(path);
  assert(data.toString("ascii",0,36).includes("-> scrypt "));
  assert(!data.includes(Buffer.from("AGE-SECRET-KEY-")));
  assert.equal(run("Export"),"exists");
  assert.deepEqual(data,readFileSync(path));
  assert.equal(run("Verify",{},true),"ok");
  assert.equal(run("Verify",{identity:generate()}),"mismatch");
  assert.equal(run("Verify",{passphrase:passphrase+"x"}),"decrypt");
  data[data.length-1]^=1;
  writeFileSync(path,data);
  assert.equal(run("Verify"),"decrypt");
  console.log("PASS age export, Unicode, verified round trip, no overwrite, mismatch, wrong passphrase and corruption");
} finally {
  rmSync(folder,{recursive:true,force:true});
}
