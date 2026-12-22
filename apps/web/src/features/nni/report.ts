import type { kinds } from "./register";

export const fields = {
  RFI: ["location", "basis", "question", "proposal"],
  MA: ["location", "material", "maker", "basis", "proof"],
  MS: ["location", "activity", "method", "safety", "basis"],
  IR: ["location", "activity", "inspectAt", "basis", "proof"],
} as const satisfies Record<typeof kinds[number], readonly string[]>;
export type Field = typeof fields[keyof typeof fields][number];

export function noteFor(kind: keyof typeof fields | "", values: Partial<Record<Field,string>>, note: string,
  label: (key: Field) => string) {
  const lines = kind ? fields[kind].flatMap(key => {
    const v = values[key]?.trim();
    return v ? [label(key) + " · " + v] : [];
  }) : [];
  return [...lines, note.trim()].filter(Boolean).join("\n");
}

export type Table = (number | string)[][];
export type ReportSection = {title: string; headers: string[]; rows: Table; printRows?: Table; widths?: number[]};
export async function sheetFor(title: string, project: string, headers: string[], rows: Table, sections: ReportSection[]=[]): Promise<ArrayBuffer> {
  const { utils, write } = await import("xlsx");
  const book = utils.book_new();
  const used=new Set<string>();
  function tab(title:string){
    const cleaned=title.replace(/[\[\]:\\/?*\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().replace(/^'+|'+$/g,"").trim()||"Sheet";
    for(let i=1;;i++){
      const suffix=i===1?"":" ("+i+")";
      const base=cleaned.slice(0,31-suffix.length).replace(/[\uD800-\uDBFF]$/,"").replace(/[' ]+$/,"");
      const name=(base||"Sheet")+suffix,key=name.normalize("NFC").toLowerCase();
      if(!used.has(key)){
        used.add(key);
        return name;
      }
    }
  }
  function append(name:string,{title,headers,rows}:ReportSection) {
    const sheet = utils.aoa_to_sheet([[title], [project], headers, ...rows]);
    sheet["!cols"] = headers.map((h,i) => ({wch: Math.min(66, rows.reduce((width,r) =>
      Math.max(width, String(r[i] ?? "").length+4), Math.max(14,h.length+4)))}));
    sheet["!autofilter"] = {ref: utils.encode_range({s:{r:2,c:0},e:{r:2+rows.length,c:headers.length-1}})};
    if (project.includes("\n")) {
      sheet["!rows"] = [{hpt: 22}, {hpt: 18 * project.split("\n").length}, {hpt: 22},
        ...rows.map(row => ({hpt: 17 * Math.max(...row.map(value => String(value).split("\n").length))}))];
    }
    sheet["!merges"] = [0,1].map(r=>({s:{r,c:0},e:{r,c:headers.length-1}}));
    utils.book_append_sheet(book,sheet,tab(name));
  }
  append("NNI-CDE",{title,headers,rows});
  for (const section of sections) append(section.title,section);
  return write(book,{type:"array",bookType:"xlsx",compression:true});
}
