import { columnsFor, finish, norm, readLine, type Columns, type QuoteResult, type QuoteRow } from "./import-grid";

type Span={str:string;x:number;y:number;width:number;height:number};
type Layout={columns:Columns; centers:number[]; starts:number[]};

function groupLines(page:Span[]):Span[][] {
  const lines:Span[][]=[];
  for (const span of page.filter(s=>s.str.trim()).sort((a,b)=>a.y-b.y || a.x-b.x)) {
    const line=lines.at(-1);
    if (line && Math.abs(span.y-line[0].y)<=Math.max(2,Math.min(line[0].height,span.height)*0.35)) line.push(span);
    else lines.push([span]);
  }
  return lines.map(line=>{
    const parts:Span[]=[];
    for (const item of line.sort((a,b)=>a.x-b.x)) {
      // PDF generators can emit one text item per word, per glyph, or per line.
      const chunks=item.str.split(/(\t+| {3,}|\s*\|\s*)/);
      let offset=0;
      const factor=item.width/Math.max(1,item.str.length);
      for (let i=0;i<chunks.length;i++) {
        const chunk=chunks[i];
        const x=item.x+offset*factor,width=chunk.length*factor;
        offset+=chunk.length;
        if (i%2 || !chunk.trim()) continue;
        const last=parts.at(-1);
        const gap=last ? x-last.x-last.width : Infinity;
        if (last && i===0 && gap<=Math.max(3,item.height*.64)) {
          last.str+=(gap>item.height*.1 || last.str.length>1 && chunk.length>1 ? " " : "")+chunk.trim();
          last.width=Math.max(last.width,x+width-last.x);
        } else parts.push({...item,str:chunk.trim(),x,width});
      }
    }
    return parts;
  });
}

function nearest(layout:Layout,x:number) {
  let idx=0;
  for (let i=1;i<layout.centers.length;i++) {
    if (Math.abs(x-layout.centers[i])<Math.abs(x-layout.centers[idx])) idx=i;
  }
  return idx;
}

function intoColumns(line:Span[],layout:Layout) {
  const cells:string[]=[];
  for (const s of line) {
    let col=nearest(layout,s.x+s.width/2);
    const {name}=layout.columns;
    // A long description usually starts under the label but extends into the next header's midpoint.
    if (Math.abs(s.x-layout.starts[name])<s.height && s.width>40) col=name;
    // The supplier may center the header but left-align the description in a very wide column.
    if (col===name-1 && cells[col] && !cells[name] && s.x>layout.centers[col]+s.height) col=name;
    cells[col]=cells[col] ? cells[col]+" "+s.str : s.str;
  }
  return cells;
}

function header(line:Span[],sheet:string,warnings:Set<string>,next?:Span[]):Layout|undefined {
  const labels=line.map(s=>s.str);
  // On scans a bold Đ in the unit header can look like B. Only correct the
  // header when the product and price columns independently identify it.
  if(labels.some(s=>/^ten\b/.test(norm(s))) && labels.some(s=>/^don gia\b/.test(norm(s)))){
    const unit=labels.findIndex(s=>norm(s)==="bvt");
    if(unit>=0) labels[unit]="ĐVT";
  }
  const columns=columnsFor(sheet,labels,warnings);
  const starts=line.map(s=>s.x);
  const centers=line.map(s=>s.x+s.width/2);
  if (columns) return {columns,starts,centers};
  if (!next || !line.some(s=>/^(?:ten|don|dvt|ma|gia|hang|unit|item)\b/.test(norm(s.str)))) return;
  // Headers in quotations are often two lines high.
  const aligned=intoColumns(next,{columns:{name:-1,price:-1,unit:-1,code:-1,note:-1},starts,centers});
  const both=columnsFor(sheet,labels.map((v,i)=>v+" "+(aligned[i] ?? "")),warnings);
  if (both) return {columns:both,starts,centers};
}

export function extractQuotePages(pages:Span[][]):QuoteResult {
  const warnings=new Set<string>();
  const rows:QuoteRow[]=[];
  let layout:Layout|undefined;
  let empty=0,missing=0;
  for (const [index,page] of pages.entries()) {
    const sheet="PDF";
    const lines=groupLines(page);
    if (!lines.length) {
      empty++;
      continue;
    }
    let pending:{code:string;name:string;y:number}|undefined;
    const start=rows.length;
    for (let n=0;n<lines.length;n++) {
      const line=lines[n];
      const detected=header(line,sheet,warnings,lines[n+1]);
      if (detected) {
        layout=detected;
        pending=undefined;
        continue;
      }
      if (!layout) continue;
      const cells=intoColumns(line,layout);
      const {columns}=layout;
      const name=cells[columns.name];
      if (name && /^((tong cong|thanh tien|thue gtgt|tong tien|grand total|subtotal)\b|cong$)/.test(norm(name))) {
        layout=undefined;
        continue;
      }
      const current=line[0];
      if (pending && (cells[columns.code] || current.y-pending.y>2.2*current.height)) pending=undefined;
      if (!cells[columns.unit] && !cells[columns.price]) {
        // Only join description fragments anchored to the item code, never page footers.
        if (cells[columns.code] && name) pending={code:cells[columns.code],name,y:current.y};
        else if (pending && name) {pending.name+=" "+name;pending.y=current.y;}
        else pending=undefined;
        continue;
      }
      if (pending) {
        cells[columns.code]=pending.code;
        cells[columns.name]=(pending.name+" "+(name ?? "")).trim();
        pending=undefined;
      }
      const item=readLine(sheet,index+1,cells,columns,undefined,warnings);
      if (item) rows.push(item);
    }
    if (start===rows.length) missing++;
  }
  if (empty) warnings.add(empty+" trang không có lớp chữ. Dùng OCR hoặc nhập tay cho các trang quét.");
  if (missing) warnings.add(missing+" trang không nhận diện được bảng đơn giá. Kiểm tra PDF hoặc nhập tay.");
  if (rows.length) warnings.add("PDF · Kiểm tra cột đơn giá, đơn vị, VAT và tên hàng xuống dòng trên bản gốc trước khi lưu.");
  return finish(rows,warnings);
}

export type QuoteOcr=(pages:number[])=>Promise<{pages:{page:number;items:Span[]}[]}>;

export async function completeQuotePages(pages:Span[][],ocr?:QuoteOcr){
  const empty=pages.flatMap((p,i)=>p.length?[]:[i+1]);
  if(!ocr || !empty.length)return extractQuotePages(pages);
  const requested=empty.slice(0,4);
  const combined=pages.slice();
  let received=0;
  try{
    const result=await ocr(requested);
    for(const {page,items} of result.pages){
      if(requested.includes(page)&&items.length){
        combined[page-1]=items;received++;
      }
    }
  }catch{
    // A disabled or busy local engine must not discard digital pages from a mixed quote.
  }
  const result=extractQuotePages(combined);
  result.warnings.unshift(received?
    "OCR cục bộ · "+received+"/"+empty.length+" trang quét. Kiểm tra dấu tiếng Việt, đơn vị và từng chữ số trước khi lưu. Mỗi lần đọc tối đa 4 trang quét.":
    "OCR cục bộ chưa có kết quả. Kiểm tra thiết lập nhận dạng, dùng tệp có lớp chữ hoặc nhập giá thủ công.");
  return result;
}

export async function readQuotePdf(bytes:Uint8Array,ocr?:QuoteOcr):Promise<QuoteResult> {
  const {loadPdfjs}=await import("../../pdf/pdfjs");
  const pdf=await loadPdfjs();
  const task=pdf.getDocument({data:bytes,cMapUrl:"/pdfjs/cmaps/",cMapPacked:true,standardFontDataUrl:"/pdfjs/standard_fonts/",
    wasmUrl:"/pdfjs/wasm/",iccUrl:"/pdfjs/iccs/"});
  try {
    const doc=await task.promise;
    if (doc.numPages>150) throw new Error("Tách báo giá thành các tệp không quá 150 trang.");
    const pages:Span[][]=[];
    let count=0;
    for (let i=1;i<=doc.numPages;i++) {
      const page=await doc.getPage(i);
      const view=page.getViewport({scale:1});
      const content=await page.getTextContent();
      count+=content.items.length;
      if (count>200000) throw new Error("PDF có quá nhiều dòng. Hãy tách thành tệp nhỏ hơn.");
      const items:Span[]=[];
      for (const item of content.items) if ("str" in item && item.str.trim()) {
        const [x,y]=view.convertToViewportPoint(item.transform[4],item.transform[5]);
        items.push({str:item.str,x,y,width:item.width,height:item.height});
      }
      pages.push(items);
      page.cleanup();
    }
    return await completeQuotePages(pages,ocr);
  } finally { await task.destroy(); }
}
