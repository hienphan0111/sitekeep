// Private stdin pipe from the Windows dialog. Never pass identity material on argv.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

function identityLine(data) {
  const lines = data.split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith("#"));
  if (lines.length !== 1 || !/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/.test(lines[0])) return null;
  return lines[0];
}

// Use the standard age passphrase format. Only the hidden age process and its
// bundled plugin receive the passphrase, never the parent shell's environment.
function runAge(bin,mode,input,passphrase) {
  const {status,stdout} = spawnSync(join(bin,"age.exe"),[mode,"-j","batchpass"],{
    env:{SystemRoot:process.env.SystemRoot,Path:bin,AGE_PASSPHRASE:passphrase,
      AGE_PASSPHRASE_WORK_FACTOR:"18",AGE_PASSPHRASE_MAX_WORK_FACTOR:"20"},
    input,cwd:bin,windowsHide:true,stdio:["pipe","pipe","ignore"],timeout:60000,maxBuffer:16384,
  });
  if(status!==0 || !stdout?.length) return null;
  return stdout;
}

function processKey({mode,path,identity,passphrase,bin}) {
  if (!["Export","Verify"].includes(mode) || !isAbsolute(path) || !isAbsolute(bin) ||
      !/\.age$/i.test(path) || /[\0\r\n]/.test(path) || /[:]/.test(path.slice(2)) ||
      typeof passphrase!=="string" || !passphrase.length || /[\0\r\n]/.test(passphrase)) return "invalid";
  const current = identityLine(identity);
  if(!current || !existsSync(join(bin,"age-plugin-batchpass.exe"))) return "configuration";
  let encrypted;
  if(mode==="Export") {
    if(passphrase.trim().length<12) return "invalid";
    if(existsSync(path)) return "exists";
    encrypted = runAge(bin,"-e",current+"\n",passphrase);
    if(!encrypted) return "encrypt";
  } else {
    const st=lstatSync(path);
    if(!st.isFile() || st.size > 16384 || st.size < 100) return "invalid";
    const fd=openSync(path,"r");
    try {
      if(fstatSync(fd).size !== st.size) return "invalid";
      encrypted=readFileSync(fd);
    } finally { closeSync(fd); }
  }
  if(!encrypted.subarray(0,37).toString("ascii").startsWith("age-encryption.org/v1\n-> scrypt ")) return "invalid";
  const plain = runAge(bin,"-d",encrypted,passphrase);
  if(!plain) return "decrypt";
  try {
    if(identityLine(plain.toString("utf8"))!==current) return "mismatch";
  } finally { plain.fill(0); }
  if(mode==="Export") {
    // Exclusive creation after the verification round trip; never overwrite another file.
    const fd = openSync(path,"wx",0o600);
    try {
      writeFileSync(fd,encrypted);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    if(!readFileSync(path).equals(encrypted)) return "io";
  }
  return "ok";
}

let code;
try {
  const payload=readFileSync(0,"utf8").replace(/^\uFEFF/,"");
  code=processKey(JSON.parse(payload));
} catch (e) {
  code=e.code==="EEXIST" ? "exists" : "io";
}
process.stdout.write(JSON.stringify({code}));
if(code!=="ok") process.exitCode=1;
