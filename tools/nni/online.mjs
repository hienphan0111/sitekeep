// Read-only by default. Only synthetic samples go into a dedicated QA project.
// No credentials in argv, URLs, redirected requests, output or error bodies.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";

class CheckError extends Error {}
function check(condition, message) {
  if (!condition) throw new CheckError(message);
}

function options(args) {
  const usage = "Tham số không hợp lệ. Xem tools/nni/online.vi.md";
  let values;
  try {
    ({values} = parseArgs({args, options:{
      "create-test": {type:"boolean"}, "fill-test": {type:"string"},
      "token-file": {type:"string"}, "local-port": {type:"string"},
    }}));
  } catch { throw new CheckError(usage); }
  const { "create-test":create, "fill-test":code, "token-file":keyFile, "local-port":port } = values;
  check(port === undefined || (/^[1-9]\d{0,4}$/.test(port) && Number(port)<=65535), usage);
  check(code === undefined || /^QA[A-F0-9]{8}$/.test(code), usage);
  check(!(create && code) && Boolean(create || code) === Boolean(keyFile), usage);
  const origin = port ? "http://127.0.0.1:"+port : "https://cde.nnibim.com";
  return {origin,create,code,keyFile};
}

function uuid(id) {
  check(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id), "Thiếu mã định danh hợp lệ.");
  return id;
}

async function publish(api, name, folderId, shared, templateId) {
  const fixture=readFileSync(new URL("../../apps/server/test/fixtures/coord-arch.ifc",import.meta.url),"utf8");
  const versions=[];
  for (const version of [1,2]) {
    const codes={suitabilityCode:"S0", revisionCode:"P01.0"+version};
    const plan=await api("/naming/validate", {folderId, names:[name], codes});
    check(plan.preflight?.state==="wip" && !plan.preflight.errors.length && plan.results[0]?.ok, "Mã hồ sơ WIP không hợp lệ.");
    const data=Buffer.from(fixture.replace("REI60",version===1?"REI60":"REI90"));
    const form=new FormData();
    form.set("comment","Kiểm thử giao thức NNI-CDE Publisher");
    form.set("suitabilityCode",codes.suitabilityCode);
    form.set("revisionCode",codes.revisionCode);
    form.set("expectedVersionId",versions.at(-1)?.versionId ?? "new");
    form.set("file",new Blob([data]),name);
    const {results}=await api("/folders/"+folderId+"/files",form);
    const [receipt]=results;
    check(results.length===1 && receipt.ok && receipt.version===version && receipt.name===name, "Không xác nhận được phiên bản.");
    const id=uuid(receipt.versionId);
    const path="/files/"+uuid(receipt.fileId);
    let latest;
    for (let i=0;i<45;i++) {
      latest=(await api(path)).latest;
      if (!["pending","processing"].includes(latest.derivativeStatus)) break;
      await sleep(1000);
    }
    check(latest.id===id && latest.revisionCode===codes.revisionCode && latest.suitabilityCode===codes.suitabilityCode &&
      latest.derivativeStatus==="ready" && latest.ifcSummary?.elementCount>=3, "Không xác nhận được dữ liệu IFC V"+version);
    versions.push({...receipt,data});
  }
  const [first,last]=versions;
  check(first.fileId===last.fileId && first.versionId!==last.versionId && !first.data.equals(last.data), "Lịch sử IFC không khớp.");
  for (const v of versions) {
    const downloaded=await api("/versions/"+v.versionId+"/download");
    check(downloaded.equals(v.data), "Nội dung IFC tải về không khớp.");
  }
  const preview={name:"Kiểm thử ghim IFC V1",templateId,versionIds:[first.versionId],targetFolderId:shared,targetSuitability:"S2"};
  const review=await api("/reviews/preview",preview);
  check(review.ok && review.files.length===1 && review.files[0].versionId===first.versionId, "Phiếu xem trước không giữ đúng V1.");
  return {preview,latestId:last.versionId};
}

async function timeline(api,date,versionId) {
  const guid="3vB2YO$MX4xv5uCqZZG0A1";
  const task={code:"QA01",name:"Kiểm tra tường mẫu",start:date,finish:date,
    actualStart:null,actualFinish:null,progress:0,guids:[guid]};
  await api("/timeline/"+versionId,{revision:0,asOf:date,tasks:[task]},"PUT");
  const plan=await api("/timeline/"+versionId);
  check(plan.revision===1 && plan.tasks[0]?.guids[0]===guid, "Không xác nhận được liên kết 4D.");
}

export async function run(args) {
  const {origin,create,code:inputCode,keyFile}=options(args);
  const deadline=AbortSignal.timeout(180000);
  async function request(path,body,method=body?"POST":"GET",key,expected=200) {
    const form=body instanceof FormData;
    const headers={"accept-language":"vi"};
    if (key) headers.authorization="Bearer "+key;
    if (body && !form) headers["content-type"]="application/json";
    const response=await fetch(origin+"/api/v1"+path, {method,headers,redirect:"error",
      body:form?body:JSON.stringify(body),signal:AbortSignal.any([deadline,AbortSignal.timeout(20000)])});
    check(response.status===expected, method+" "+path+" HTTP "+response.status);
    if (path.endsWith("/download")) return Buffer.from(await response.arrayBuffer());
    return response.json();
  }
  check((await request("/health")).ok && (await request("/app-info")).product==="NNI-CDE", "Máy chủ NNI-CDE chưa sẵn sàng.");
  await request("/modules",undefined,"GET",undefined,401);
  if (!keyFile) return {mode:"read",origin,health:true,anonymousModules:401};
  const key=readFileSync(keyFile,"utf8").trim();
  check(/^(sitekeep|7dcde)_api_[a-zA-Z0-9_-]{43}$/.test(key), "Cần tệp riêng chứa một khóa API NNI-CDE hợp lệ.");
  const code=inputCode ?? "QA"+randomBytes(4).toString("hex").toUpperCase();
  const name="NNI-CDE QA "+code;
  const project=create
    ? await request("/projects/from-template",{name,code,templateId:"iso19650-vi",language:"vi",slotCompanies:{}},"POST",key)
    : (await request("/projects",undefined,"GET",key)).find(p=>p.code===code);
  check(project?.name===name && project.code===code && project.isProjectAdmin && !project.closedAt, "Không có dự án QA phù hợp hoặc thiếu quyền quản trị dự án.");
  const path="/projects/"+uuid(project.id);
  const api=(p,b,m)=>request(path+p,b,m,key);
  console.log("QA",code,origin+path);
  const current=await api("/getting-started");
  // API tokens must stay out of financial and site records, even for admins.
  await request(path+"/estimates",undefined,"GET",key,403);
  await request(path+"/site-quality",undefined,"GET",key,403);
  check(current.members===false && current.upload===false && current.review===false,
    "Dự án QA đã có dữ liệu hoặc có thành viên khác. Dừng trước khi ghi.");
  const browse=id=>api("/folders/"+uuid(id)+"/contents");
  const root=await browse(project.rootFolderId);
  const wip=root.folders.find(f=>f.state==="wip");
  const shared=root.folders.find(f=>f.state==="shared");
  const team=wip && (await browse(wip.id)).folders.find(f=>f.name==="Đơn vị thiết kế");
  const workflow=(await api("/workflow-templates?kind=review")).find(f=>f.name==="Kiểm tra nội bộ trước khi chia sẻ");
  check(current.naming && team && shared && workflow && !root.folders.some(f=>f.name==="Dự toán"),
    "Cần dự án mới từ mẫu ISO 19650 Việt Nam.");
  const {preview,latestId}=await publish(api,code+"-TK-ZZ-01-M3-A-0001.ifc",uuid(team.id),uuid(shared.id),uuid(workflow.id));
  const date=new Date().toISOString().slice(0,10);
  await timeline(api,date,latestId);
  return {mode:"qa",origin,code,preview,latestId,versions:2,tasks:1,estimates:403,siteQuality:403};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const {preview,latestId,...summary}=await run(process.argv.slice(2));
    console.log(JSON.stringify({...summary,...(preview?{previewVersion:1}:{})}));
  } catch (error) {
    console.error(error instanceof CheckError ? error.message : "Không thể kiểm thử. Kiểm tra tệp khóa, phiên bản Node, kết nối và thời gian xử lý.");
    process.exitCode=1;
  }
}
