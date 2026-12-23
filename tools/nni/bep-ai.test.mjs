// Uses synthetic input only. No subscription, executable or network is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runJob } from "./bep-ai.mjs";

const quote = "Điểm chất lượng IFC tối thiểu 90%.";
const suggestion = { sectionId:"a", key:"ifcScore", stage:"review", value:"90", quote };
const response = JSON.stringify({ suggestions:[suggestion] });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "nni-bep-ai-"));
  t.after(() => rm(dir, { recursive:true, force:true, maxRetries:3 }));
  const file = join(dir,"Hồ sơ & [mẫu].json");
  const section = { id:"a", title:"Điều 6", body:quote };
  const job = { type:"nni-bep/1", provider:"codex", sections:[section], id:randomUUID(), expiresAt:Date.now()+1_800_000 };
  const save = data => writeFile(file, JSON.stringify(data));
  await save(job);
  return { file, dir, job, section, save, output:file.replace(/\.json$/, ".result.json") };
}

test("blocks invalid jobs before confirmation or CLI access", async t => {
  const { file, dir, job, section, save } = await fixture(t);
  let asked = false;
  const hooks = { show:()=>{}, confirm:async()=>{ asked=true;return false; }, invoke:async()=>assert.fail() };
  for (const change of [
    { type:"nni-bep-result/1" }, { id:".." }, { provider:"cmd.exe" }, { command:"ignored" },
    { expiresAt:Date.now()-1 }, { expiresAt:Date.now()+3_600_000 }, { expiresAt:"later" },
    { sections:[] }, { sections:[section, section] }, { sections:[{...section,extra:"ignored"}] },
    { sections:[{...section,id:"../path"}] }, { sections:[{...section,body:"x".repeat(30_000)}] },
    { sections:Array.from({ length:41 },(_,i)=>({...section,id:String(i)})) },
  ]) {
    await save({...job,...change});
    await assert.rejects(runJob([file],hooks));
  }
  for (const args of [[], [dir], [file,"--yes"], [file,file], ["--dry-run"], [file+".txt"]]) {
    await assert.rejects(runJob(args,hooks));
  }
  assert.equal(asked,false);
});

test("Windows launcher handles literal JSON paths and supports a no-send check", { skip:process.platform !== "win32" }, async t => {
  const { file, dir } = await fixture(t);
  const script = fileURLToPath(new URL("./BEP-AI.ps1", import.meta.url));
  const args = ["-NoLogo","-NoProfile","-File",script,"-JobPath",file,"-DryRun"];
  const result = await promisify(execFile)("powershell.exe",args,{windowsHide:true});
  assert.match(result.stdout,/Codex/);
  assert.equal((await readdir(dir)).length,1);
});

test("dry run and cancellation never call CLI or write, and control characters cannot alter the preview", async t => {
  const { file, dir, job, section, save } = await fixture(t);
  await save({...job,sections:[{...section,title:"\u202eAI",body:quote+"\r\n\u001b[2J\u009b\u2028"}]});
  let confirmations = 0;
  const lines = [];
  const hooks = { show:line=>lines.push(line), confirm:async()=>{ confirmations++; return false; }, invoke:async()=>assert.fail() };
  await runJob(["--dry-run",file],hooks);
  assert.equal(confirmations,0);
  await runJob([file],hooks);
  assert.equal(confirmations,1);
  assert.equal((await readdir(dir)).length,1);
  assert.match(lines.join(" "), /Codex/);
  assert.ok(lines.join(" ").includes(quote));
  assert.doesNotMatch(lines.join(" "), /[\u001b\r\u009b\u2028\u202e]/);
});

test("only confirmed content goes to the selected provider and existing results are never overwritten", async t => {
  const { file, job, save, output } = await fixture(t);
  await save({...job,provider:"claude"});
  const calls = [];
  const hooks = {
    show:()=>{},
    confirm:async provider=>{ calls.push(["confirm",provider]); return true; },
    invoke:async (provider, sections)=>{ calls.push(["invoke",provider,sections]); return response; },
  };
  await runJob([file],hooks);
  assert.deepEqual(calls,[["confirm","claude"],["invoke","claude",job.sections]]);
  await assert.rejects(runJob([file],hooks));
  assert.equal(calls.length,2);
  assert.deepEqual(JSON.parse(await readFile(output, "utf8")),{
    type:"nni-bep-result/1",id:job.id,provider:"claude",suggestions:[suggestion],
  });
});

test("rechecks expiry after confirmation, rejects invalid suggestions and avoids write races", async t => {
  const { file, output, job } = await fixture(t);
  let time = Date.now();
  const hooks = { show:()=>{}, confirm:async()=>true, invoke:async()=>"{}", now:()=>time };
  await assert.rejects(runJob([file],{...hooks,confirm:async()=>{time=job.expiresAt;return true;},invoke:async()=>response}));
  time = Date.now();
  await assert.rejects(runJob([file],hooks));
  await assert.rejects(runJob([file],{...hooks,invoke:async()=>{
    await writeFile(output,"keep",{flag:"wx"});
    return response;
  }}));
  assert.equal(await readFile(output,"utf8"),"keep");
});
