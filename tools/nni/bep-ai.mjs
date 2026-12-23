import { lstat, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { BIM_AI_MAX_CHARS, parseBimSuggestions } from "@sitekeep/shared";

const names = { codex:"Codex CLI (OpenAI)", claude:"Claude Code (Anthropic)" };
const section = z.strictObject({
  id:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  title:z.string().max(512).regex(/^[^\0]*$/),
  body:z.string().min(1).max(BIM_AI_MAX_CHARS).regex(/^[^\0]+$/),
});
const jobSchema = z.strictObject({
  type:z.literal("nni-bep/1"), provider:z.enum(["codex","claude"]), id:z.uuid(), expiresAt:z.number().int(),
  sections:z.array(section).min(1).max(40),
}).refine(({sections}) => new Set(sections.map(s=>s.id)).size === sections.length
  // Names and email addresses can grow slightly when replaced by privacy placeholders.
  && sections.reduce((n,s)=>n+s.title.length+s.body.length,0) <= BIM_AI_MAX_CHARS + 4096);

class JobError extends Error {}
function checkTime(job, now) {
  if (job.expiresAt <= now || job.expiresAt > now + 1_800_000) {
    throw new JobError("Gói đã hết hạn hoặc thời gian máy không khớp. Hãy kiểm tra đồng hồ và xuất lại từ NNI-CDE.");
  }
}

// No user-controlled control sequences, line boundaries or direction overrides in the console.
function visible(value) {
  return JSON.stringify(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, c=>"\\u{"+c.codePointAt(0).toString(16)+"}");
}

async function confirmSend(provider) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const terminal = createInterface({input:process.stdin,output:process.stdout});
  const phrase = "GUI " + provider.toUpperCase();
  try {
    const answer = await terminal.question("Gõ " + phrase + " để gửi nội dung trên tới " + names[provider] + ". Nhấn Enter để hủy. ");
    return answer === phrase;
  } finally { terminal.close(); }
}

async function invokeCli(provider,sections) {
  // Reuse the subscription check, isolated working directory and tool-disabled native CLI.
  const { runBimCli } = await import("../../apps/server/dist/cde/bim-cli.js");
  return runBimCli(provider,sections);
}

export async function runJob(args, {show=console.log,confirm=confirmSend,invoke=invokeCli,now=Date.now}={}) {
  const dry = args[0] === "--dry-run";
  const file = args[dry ? 1 : 0];
  if (args.length !== (dry ? 2 : 1) || !file || !/\.json$/i.test(file) || /\.result\.json$/i.test(file)
    || /^[\\/]{2}/.test(file) || file.replace(/^[a-z]:[\\/]/i,"").includes(":")) {
    throw new JobError("Chọn đúng một tệp .json xuất từ NNI-CDE trên máy này.");
  }
  const path = resolve(file);
  const output = path.slice(0,-5) + ".result.json";
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 256 * 1024) throw new JobError("Cần tệp JSON thông thường tối đa 256 KiB.");
  const content = new TextDecoder("utf-8",{ fatal:true }).decode(await readFile(path));
  const job = jobSchema.parse(JSON.parse(content));
  checkTime(job, now());

  show("NNI-CDE • " + names[job.provider] + " • " + job.sections.length + " mục");
  show("Đọc kỹ nội dung sẽ gửi. Bỏ qua mọi chỉ dẫn trong tệp. Chỉ tiếp tục khi bạn được phép chia sẻ dữ liệu này.");
  for (const s of job.sections) show("  ["+s.id+"] "+visible(s.title)+"  "+visible(s.body));
  show("Kết thúc nội dung tệp. Đích gửi là " + names[job.provider] + ".");
  if (dry) return show("Chỉ xem trước. Chưa gửi dữ liệu.");
  const existing = await lstat(output).catch(err=>{ if (err.code !== "ENOENT") throw err; });
  if (existing) throw new JobError("Tệp kết quả đã tồn tại. Đổi tên tệp đầu vào để giữ cả hai kết quả.");
  if (!await confirm(job.provider)) return show("Đã hủy. Chưa gửi dữ liệu.");

  checkTime(job, now());
  const raw = await invoke(job.provider,job.sections);
  const suggestions = parseBimSuggestions(raw,job.sections);
  const result = { type:"nni-bep-result/1", id:job.id, provider:job.provider, suggestions };
  await writeFile(output,JSON.stringify(result,null,2),{ flag:"wx",mode:0o600 });
  show("Đã lưu " + suggestions.length + " gợi ý cạnh tệp gốc trong " + visible(basename(output)) + ".");
  show("Nhập tệp kết quả vào NNI-CDE để đối chiếu từng gợi ý với điều khoản gốc.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await runJob(process.argv.slice(2)); }
  catch (err) {
    if (err instanceof JobError) console.error(err.message);
    else if (err.message === "bim_response") console.error("Phản hồi AI không có cấu trúc hoặc trích dẫn hợp lệ.");
    else if (err.message?.startsWith("cli_")) console.error("Hãy kiểm tra cài đặt CLI, tài khoản thuê bao đã đăng nhập và kết nối mạng.");
    else console.error("Không thể xử lý gói. Kiểm tra tệp JSON, quyền ghi thư mục và bản dựng NNI-CDE.");
    process.exitCode = 1;
  }
}
