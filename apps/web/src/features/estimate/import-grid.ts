/** Shared extraction for supplier sheets and columns reconstructed from a PDF text layer.
 * Source rows remain separate, even when two descriptions share the same resource code. */
export type QuoteKind = "material" | "equipment" | "labor" | "machine";
export type QuoteRow = {
  code:string; name:string; unit:string; price:number|null; kind:QuoteKind;
  sheet:string; row:number; note:string; freight?:number; supplier?:string; date?:string;
};
export interface QuoteResult {rows:QuoteRow[]; warnings:string[]}
export interface QuoteMapping {
  sheet:string;
  firstRow:number;
  lastRow?:number;
  name:string;
  unit:string;
  price:string;
  code?:string;
  note?:string;
  kind?:QuoteKind;
}
export interface QuoteTable {sheet:string; data:unknown[][]}
export interface Columns {
  code:number; name:number; unit:number; price:number; note:number; kind?:QuoteKind;
  monthly?:boolean; linked?:boolean; machineCost?:boolean; foreign?:boolean; category?:number;
}

const text=(v:unknown)=>typeof v==="string" || typeof v==="number"
  ? String(v).normalize("NFC").replace(/\s+/g," ").trim() : "";
export const norm=(v:unknown)=>text(v).normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
  .replace(/đ/g,"d").replace(/[^a-z0-9]+/g," ").trim();

export function parseQuotePrice(input:unknown):number|null {
  if (typeof input==="number") return input>=0 && Number.isFinite(input) && input<=Number.MAX_SAFE_INTEGER ? input : null;
  let value=text(input).replace(/^(?:vnd|vnđ|₫|đ)\s*|\s*(?:vnd|vnđ|₫|đ|đồng)$/gi,"").trim();
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(value)) value=value.replace(/ /g,"");
  if (!/^\d+(?:[.,]\d+)*$/.test(value)) return null;
  // Comma or dot can be a thousands separator. Keep numeric Excel cell precision untouched.
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(value)) value=value.replace(/\./g,"").replace(",",".");
  else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(value)) value=value.replace(/,/g,"");
  else if (/^\d+(?:[.,]\d+)?$/.test(value)) value=value.replace(",",".");
  else return null;
  return parseQuotePrice(Number(value));
}

function kindOf(label:string):QuoteKind|undefined {
  if (label==="tb") return "equipment";
  if (label==="m" || label==="mtc") return "machine";
  if (label==="nc") return "labor";
  if (label==="vl" || label==="vt") return "material";
  if (/\b(?:ca may|may thi cong|may va thiet bi thi cong|thiet bi thi cong|machine|machinery)\b/.test(label)) return "machine";
  if (/\b(?:nhan cong|labor|labour)\b/.test(label)) return "labor";
  if (/\b(?:thiet bi|equipment)\b/.test(label)) return "equipment";
  if (/\b(?:vat lieu|vat tu|material)\b/.test(label)) return "material";
  return undefined;
}

const foreignCurrency=(label:string)=>/\b(usd|eur|cny|sgd|jpy|gbp|hkd|krw|thb|nghin dong|ngan dong|trieu dong|1000 d|1000 dong)\b/.test(norm(label))
  || /[$€£¥]/.test(label);
const total=/^(?:tong|cong|vat|thue|gtgt|tong cong\b.*|tong (?:tien|gia tri|truoc|sau|chi phi|hop)\b.*|cong (?:tien|truoc|sau|thanh tien)\b.*|thue (?:suat|gtgt|vat)\b.*|vat [0-9]+|(?:thanh tien|thanh toan|chiet khau|grand total|sum|subtotal|total|bao gia)(?: .*|$))$/;
const nameHeader=/^(?:ten(?: |$)|mo ta|dien giai|noi dung|mat hang|hang hoa|san pham|chung loai|danh muc|vat tu|vat lieu|thiet bi|loai nhien lieu|quy cach|item description|description|product(?: name)?$|item(?: name)?$|name$)/;
const priceHeader=/^(?:don gia|d g|dg|gia(?:$| ban| thang| bao| chua| truoc| sau| da| vat| net| niem yet| cung cap| vnd| d\b)|unit price|unit cost|price|rate)(?: |$)/;
const unitHeader=/^(?:don vi(?: tinh)?|dvt|dv|d v t|unit|uom|unit of measure|dvi|dv tinh)(?: unit| dvt| uom)?$/;
const codeHeader=/^(?:ma(?:$| |so)|sku$|code$|model$|product code|item code|part number)/;
const vatIncluded=/\b(sau|co thue|da gom|da bao gom|gom vat|including|incl)\b/;
const vatExcluded=/\b(chua|truoc|khong gom|khong bao gom|excluding|excl)\b/;

export function columnsFor(sheet:string,cells:unknown[],warnings:Set<string>):Columns|null {
  const headers=cells.map(norm);
  const unit=headers.findIndex(v=>unitHeader.test(v));
  if (unit===-1) return null;
  const code=headers.findIndex(v=>codeHeader.test(v));
  const name=headers.findIndex(v=>nameHeader.test(v) && !/^(?:ten don vi|ten cong trinh)/.test(v));
  if (name===-1) return null;
  const note=headers.findIndex(v=>/^(ghi chu|nguon|note|remark|xuat xu)/.test(v));
  const category=headers.findIndex(v=>/^(phan loai|nhom|loai|category)$/.test(v));
  const base={name,unit,code,note,category};
  // Recognize the project's estimate workbook by headers too, never the file name alone.
  if (norm(sheet)==="gia thang" && headers[5]?.startsWith("gia thang") && name===2 && code===1 && unit===3) {
    const linked=headers[4]==="cuoc" && headers[6]==="gia hien truong" && headers[7]==="nhom" &&
      headers[8]==="nha cung cap" && headers[9]==="ngay gia";
    return {...base,price:5,monthly:true,...linked && {linked,note:11}};
  }
  if (norm(sheet)==="nhan cong" && headers[19]?.startsWith("don gia nhan cong")) {
    return {...base,price:19,kind:"labor"};
  }
  if (norm(sheet)==="may" && headers[4]?.startsWith("nguyen gia") && headers[10]?.startsWith("chi phi")) {
    return {...base,price:10,kind:"machine",machineCost:true};
  }
  const prices=headers.flatMap((v,i)=>priceHeader.test(v) && !/\b(thanh tien|tong cong|so luong)\b/.test(v) ? [i] : []);
  if (!prices.length) return null;
  const preferred=prices.filter(i=>vatExcluded.test(headers[i]));
  const price=preferred.length===1 ? preferred[0] : prices[0];
  const foreign=foreignCurrency(text(cells[price]));
  if (prices.length>1 || vatIncluded.test(headers[price])) {
    warnings.add(sheet+" · Kiểm tra cột giá và VAT đã chọn (“"+text(cells[price])+"”).");
  }
  return {...base,price,foreign,kind:kindOf(headers[name]) ?? kindOf(norm(sheet))};
}

function column(value:string|undefined) {
  if (!value?.trim()) return -1;
  const name=value.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(name)) throw new Error("Nhập tên cột Excel như A, B hoặc AA.");
  return Array.from(name).reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
}
function manual(mapping:QuoteMapping):Columns {
  const {firstRow,lastRow}=mapping;
  const [name,unit,price,code,note]=[mapping.name,mapping.unit,mapping.price,mapping.code,mapping.note].map(column);
  const used=[name,unit,price,code,note].filter(i=>i>=0);
  if (!Number.isInteger(firstRow) || firstRow<1 || (lastRow!=null && (!Number.isInteger(lastRow) || lastRow<firstRow)) ||
      Math.min(name,unit,price)<0 || Math.max(...used)>=256 || used.length!==new Set(used).size) {
    throw new Error("Kiểm tra số dòng và cột tên, đơn vị, đơn giá. Mỗi cột chỉ dùng một lần.");
  }
  return {name,unit,price,code,note,kind:mapping.kind};
}

export function readLine(sheet:string,row:number,cells:unknown[],columns:Columns,section:QuoteKind|undefined,
  warnings:Set<string>):QuoteRow|null {
  const code=text(cells[columns.code]);
  const name=text(cells[columns.name]);
  const unit=text(cells[columns.unit]);
  const label=norm(name);
  const header=unitHeader.test(norm(unit)) && (nameHeader.test(label) || cells[columns.price]==null);
  if (!name || (!columns.linked && (total.test(label) || header)) || (!unit && cells[columns.price]==null)) return null;
  if (columns.machineCost && (!code || norm(unit)!=="ca")) return null;
  const kind=columns.category!=null && columns.category>=0 ? kindOf(norm(cells[columns.category])) : undefined;
  const guess=norm(unit)==="ca" ? "machine" : norm(unit)==="cong" ? "labor" : undefined;
  const note=text(cells[columns.note]);
  const value=cells[columns.price];
  const price=columns.foreign ? null : parseQuotePrice(value);
  if (columns.foreign || (price===null && foreignCurrency(text(value)))) warnings.add(sheet+" · Kiểm tra tiền tệ hoặc hệ số quy đổi. Hãy nhập đơn giá bằng VND.");
  const item:QuoteRow={code,name,unit,kind:kind ?? section ?? columns.kind ?? guess ?? "material",price,sheet,row,note};
  if(!columns.linked)return item;
  const freight=parseQuotePrice(cells[4]);
  if(freight===null)warnings.add("Kiểm tra cước vận chuyển tại Giá tháng, dòng "+row+".");
  const rawDate=text(cells[9]),ms=Date.parse(rawDate);
  const date=Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===rawDate ? rawDate : "";
  if(rawDate && !date)warnings.add("Ngày giá không hợp lệ tại dòng "+row+". Kiểm tra định dạng YYYY-MM-DD.");
  return {...item,price:freight===null?null:price,freight:freight ?? 0,supplier:text(cells[8]),date};
}

export function finish(rows:QuoteRow[],warnings:Set<string>):QuoteResult {
  const seen=new Set<string>(),duplicates=new Set<string>();
  let missing=0;
  for (const item of rows) {
    if (item.price===null || !item.unit) missing++;
    if (!item.code) continue;
    const code=item.code.toUpperCase();
    if (seen.has(code)) duplicates.add(code);
    seen.add(code);
  }
  if (duplicates.size) warnings.add("Có "+duplicates.size+" mã trùng. Đối chiếu tên, quy cách và đơn vị của từng dòng trước khi dùng.");
  if (missing) warnings.add("Có "+missing+" dòng thiếu đơn vị hoặc đơn giá hợp lệ. Kiểm tra trước khi lưu.");
  if (!rows.length && !warnings.size) warnings.add("Chưa tìm thấy bảng có cột tên, đơn vị và đơn giá. Kiểm tra cột hoặc nhập tay.");
  return {rows,warnings:Array.from(warnings)};
}

export function parseQuoteTables(tables:QuoteTable[],mapping?:QuoteMapping):QuoteResult {
  const warnings=new Set<string>();
  const rows:QuoteRow[]=[];
  const monthly=!mapping && tables.find(t=>norm(t.sheet)==="gia thang" &&
    t.data.slice(0,30).some(r=>r && columnsFor(t.sheet,r,warnings)?.monthly));
  const sources=mapping ? tables.filter(t=>t.sheet===mapping.sheet) : monthly ? [monthly] : tables;
  if (!sources.length && mapping) throw new Error("Không tìm thấy trang tính đã chọn.");
  if (monthly) warnings.add(monthly.sheet+" · Dùng giá tháng trước VAT, gồm cả nhân công và ca máy. Giữ từng dòng theo bảng nguồn.");
  for (const {sheet,data} of sources) {
    let columns=mapping ? manual(mapping) : null;
    let section:QuoteKind|undefined;
    let foreign=false;
    const limit=Math.min(mapping?.lastRow ?? data.length,data.length);
    for (let i=(mapping?.firstRow ?? 1)-1;i<limit;i++) {
      const cells=data[i];
      if (!cells?.length) continue;
      if (!mapping) {
        const header=columnsFor(sheet,cells,warnings);
        if (header) {
          columns=header;
          columns.foreign ||= foreign;
          if (header.kind) section=header.kind;
          continue;
        }
        if (!columns) {
          const title=cells.map(text).join(" ");
          if (foreignCurrency(title)) foreign=true;
          section=kindOf(norm(title)) ?? section;
          continue;
        }
        if (!text(cells[columns.unit]) && cells[columns.price]==null) {
          const label=kindOf(norm(cells[columns.name]));
          if (label) section=label;
          continue;
        }
      }
      if (!columns) continue;
      const item=readLine(sheet,i+1,cells,columns,section,warnings);
      if (item) rows.push(item);
    }
  }
  return finish(rows,warnings);
}
