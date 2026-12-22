import type {WorkBook,WorkSheet,CellObject} from "xlsx";
import {addDays} from "@sitekeep/shared";
import {codeKey,maxRows,validDate,type Task} from "./timeline";

type Field=keyof Task|"asOf";
export type SourcePlan={tasks:Task[];asOf:string|null;source:string;ignored:number};
export class PlanError extends Error {
  constructor(public key:"unsupported"|"empty"|"badSheet"|"badCell"|"limit"|"multiple"|"tooLarge",public row?:number){super(key);}
}
const normalize=(v:string)=>v.trim().toLowerCase().replace(/đ/g,"d").normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
const names:Record<Field,string[]>={
  code:["wbs","macongviec","macv","mact","macongtac","code","ma","taskid","id","activityid","activitycode"],
  name:["tencongviec","tencv","tencongtac","congviec","congtac","ten","name","taskname","activityname","task","noidungcongviec"],
  start:["batdau","ngaybd","batdaukh","batdaukehoach","ngaybatdau","ngaybatdaukehoach","start","plannedstart","baselinestart","startdate"],
  finish:["ketthuc","ngaykt","ketthuckh","ketthuckehoach","ngayketthuc","ngayketthuckehoach","finish","end","plannedfinish","baselinefinish","finishdate"],
  actualStart:["batdauthucte","ngaybatdauthucte","actualstart","thuctebatdau"],
  actualFinish:["ketthucthucte","ngayketthucthucte","actualfinish","thucteketthuc"],
  progress:["hoanthanh","thuchien","thucte","phantramhoanthanh","tiendo","tylehoanthanh","percentcomplete","complete","progress","pctcomplete"],
  guids:["globalid","guid","guids","ifcglobalid","globalids"],
  asOf:["ngaychot","ngaybaocao","statusdate","datadate","asof"],
};
const fields=new Map(Object.entries(names).flatMap(([k,list])=>list.map(n=>[n,k as Field] as const)));
const indexLinks=(tasks:Task[])=>new Map(tasks.map(t=>[codeKey(t.code),t.guids]));
const str=(cell?:CellObject)=>String(cell?.v ?? "").trim();
const pad=(s:string)=>s.padStart(2,"0");
function day(value:string,row:number) {
  if (!value || value==="NA") return null;
  const dmy=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(value);
  const iso=dmy ? dmy[3]+"-"+pad(dmy[2])+"-"+pad(dmy[1]) : value.split(/[T ]/)[0];
  if (!validDate(iso)) throw new PlanError("badCell",row);
  return iso;
}
function percent(v:string,row:number) {
  if (!v) return 0;
  if (!/^\d+(?:[.,]\d+)?\s*%?$/.test(v)) throw new PlanError("badCell",row);
  return Number(v.replace("%","").replace(",","."));
}
export async function parseBook(wb:WorkBook,previous:Task[]=[]):Promise<SourcePlan>{
  const {utils}=await import("xlsx");
  const links=indexLinks(previous);
  let result:SourcePlan|null=null;
  for (const name of wb.SheetNames) {
    const ws:WorkSheet=wb.Sheets[name];
    if (!ws["!ref"]) continue;
    const range=utils.decode_range(ws["!ref"]);
    const cell=(r:number,c:number)=>ws[utils.encode_cell({r,c})] as CellObject|undefined;
    for (let r=range.s.r;r<=Math.min(range.e.r,range.s.r+40);r++) {
      const columns=new Map<Field,number>();
      for (let c=range.s.c;c<=Math.min(range.e.c,range.s.c+90);c++) {
        const key=fields.get(normalize(str(cell(r,c))));
        if (key && !columns.has(key)) columns.set(key,c);
      }
      if (!columns.has("code") || !columns.has("name") || !columns.has("start") || !columns.has("finish")) continue;
      if (result) throw new PlanError("multiple");
      if (range.e.r-r>maxRows+100 || ws["!fullref"]) throw new PlanError("limit");
      const tasks:Task[]=[];
      let asOf:string|null=null;
      for (let i=r+1;i<=range.e.r;i++) {
        const row=i+1;
        function read(key:Field) {
          const item=columns.has(key) ? cell(i,columns.get(key)!) : undefined;
          if (item?.t==="e" || (item?.f && item.v==null)) throw new PlanError("badCell",row);
          return item;
        }
        if (![...columns.keys()].some(key=>str(read(key)))) continue;
        function date(key:Field) {
          const item=read(key);
          if (item && typeof item.v==="number") {
            const n=Math.floor(item.v);
            if (n<1 || n>110000 || (n===60 && !wb.Workbook?.WBProps?.date1904)) throw new PlanError("badCell",row);
            return day(addDays(wb.Workbook?.WBProps?.date1904 ? "1904-01-01" : n<60 ? "1899-12-31" : "1899-12-30",n),row);
          }
          return day(str(item),row);
        }
        const code=(read("code")?.w ?? str(read("code"))).trim();
        const start=date("start"),finish=date("finish"),reported=date("asOf");
        if (!code || !str(read("name")) || !start || !finish || (reported && asOf && asOf!==reported)) throw new PlanError("badCell",row);
        if (reported) asOf=reported;
        const progressCell=read("progress");
        const progress=typeof progressCell?.v==="number" && String(progressCell.z).includes("%")
          ? Number((progressCell.v*100).toFixed(6)) : percent(str(progressCell),row);
        const guids=columns.has("guids") ? str(read("guids")).split(/[,;\s]+/).filter(Boolean) : links.get(codeKey(code)) ?? [];
        tasks.push({code,name:str(read("name")),start,finish,progress,actualStart:date("actualStart"),actualFinish:date("actualFinish"),guids});
      }
      if (!tasks.length) throw new PlanError("empty");
      result={tasks,asOf,source:name,ignored:0};
      break;
    }
  }
  if (!result) throw new PlanError("badSheet");
  return result;
}

export function parseXml(value:string,previous:Task[]=[]):SourcePlan {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(value)) throw new PlanError("unsupported");
  const doc=new DOMParser().parseFromString(value,"application/xml");
  const root=doc.documentElement;
  const children=(node:Element|undefined,name:string)=>Array.from(node?.children ?? []).filter(e=>e.localName.toLowerCase()===name.toLowerCase());
  const get=(node:Element|undefined,name:string)=>children(node,name)[0]?.textContent?.trim() ?? "";
  if (root.localName.toLowerCase()!=="project" || doc.querySelector("parsererror")) throw new PlanError("unsupported");
  const links=indexLinks(previous);
  const asOf=day(get(root,"StatusDate"),0);
  const tasks:Task[]=[];
  let ignored=0;
  for (const [i,node] of children(children(root,"Tasks")[0],"Task").entries()) {
    if (get(node,"Summary")==="1" || get(node,"UID")==="0" || get(node,"IsNull")==="1" || get(node,"Active")==="0") {
      ignored++;
      continue;
    }
    const baseline=children(node,"Baseline").find(n=>get(n,"Number")==="0");
    const dates=get(baseline,"Start") && get(baseline,"Finish") ? baseline : node;
    const row=i+1;
    const start=day(get(dates,"Start"),row),finish=day(get(dates,"Finish"),row);
    const code=get(node,"WBS") || get(node,"UID") || get(node,"ID");
    if (!code || !start || !finish) throw new PlanError("badCell",row);
    tasks.push({code,name:get(node,"Name"),start,finish,actualStart:day(get(node,"ActualStart"),row),
      actualFinish:day(get(node,"ActualFinish"),row),progress:percent(get(node,"PercentComplete"),row),guids:links.get(codeKey(code)) ?? []});
    if (tasks.length>maxRows) throw new PlanError("limit");
  }
  if (!tasks.length) throw new PlanError("empty");
  return {tasks,asOf,source:"MS Project XML",ignored};
}

export async function importPlan(file:File,previous:Task[]) {
  if (file.size>8*1024*1024) throw new PlanError("tooLarge");
  if (/\.xml$/i.test(file.name)) {
    const bytes=new Uint8Array(await file.arrayBuffer());
    const enc=bytes[0]===255 ? "utf-16le" : bytes[0]===254 ? "utf-16be" : "utf-8";
    return parseXml(new TextDecoder(enc,{fatal:true}).decode(bytes),previous);
  }
  if (!/\.xlsx?$/i.test(file.name)) throw new PlanError("unsupported");
  const {read}=await import("xlsx");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if (!((bytes[0]===80 && bytes[1]===75) || (bytes[0]===208 && bytes[1]===207))) throw new PlanError("unsupported");
  const wb=read(bytes,{type:"array",cellNF:true,sheetRows:maxRows+150});
  return parseBook(wb,previous);
}
