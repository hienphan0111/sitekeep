import type { WorkBook, WorkSheet } from "xlsx";
import { parseQuoteTables, type QuoteMapping, type QuoteResult, type QuoteTable } from "./import-grid";
export { parseQuotePrice,parseQuoteTables } from "./import-grid";
export type { QuoteKind,QuoteRow,QuoteResult,QuoteMapping,QuoteTable } from "./import-grid";

const maxRows=30000;
const maxColumns=256;
const maxCells=600000;

async function readSheet(file:File,bytes:Uint8Array,mapping?:QuoteMapping):Promise<QuoteResult> {
  const compound=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((v,i)=>bytes[i]===v);
  const zipped=[0x50,0x4b,3,4].every((v,i)=>bytes[i]===v);
  if (!compound && !zipped) throw new Error("Tệp không phải sổ Excel. Hãy lưu lại dưới dạng XLSX.");
  const xlsx=await import("xlsx");
  let book:WorkBook;
  try {
    book=xlsx.read(bytes,{type:"array",sheetRows:maxRows+1,cellHTML:false,cellFormula:false,
      ...mapping && {sheets:mapping.sheet}});
  } catch {
    throw new Error("Không đọc được tệp Excel. Kiểm tra định dạng và mật khẩu bảo vệ.");
  }
  const tables:QuoteTable[]=[];
  let count=0;
  for (const [index,sheet] of book.SheetNames.entries()) {
    if (mapping ? sheet!==mapping.sheet : book.Workbook?.Sheets?.[index]?.Hidden) continue;
    const ws:WorkSheet|undefined=book.Sheets[sheet];
    if (!ws?.["!ref"]) continue;
    // Walk the actual cells so a distant formatting mark never expands into a large dense grid.
    const data:unknown[][]=[];
    for (const [address,cell] of Object.entries(ws)) {
      if (address.startsWith("!") || cell.v==null) continue;
      const {r,c}=xlsx.utils.decode_cell(address);
      if (r>=maxRows || c>=maxColumns || ++count>maxCells) {
        throw new Error("Bảng báo giá quá lớn. Tách thành các bảng nhỏ hơn rồi đọc lại.");
      }
      // Never run formulas, scripts or external links. Only use values cached in the workbook.
      const value=cell.t==="e" ? null
        : cell.t==="n" && /^0\d+$/.test(cell.w ?? "") ? cell.w : cell.v;
      (data[r] ??=[])[c]=value;
    }
    tables.push({sheet,data});
  }
  const result=parseQuoteTables(tables,mapping);
  if (result.rows.length) result.warnings.push("Đọc giá trị đã lưu trong tệp "+file.name+". Hãy tính lại công thức và lưu Excel trước khi nhập nếu số liệu đã thay đổi.");
  return result;
}

/** Local-only extraction. The caller previews and confirms the selected rows before persistence. */
export async function readQuotation(file:File,mapping?:QuoteMapping,ocr?:import('./import-pdf').QuoteOcr):Promise<QuoteResult> {
  if (!file.size || file.size>25*1024*1024) throw new Error("Chọn một tệp báo giá có dữ liệu, tối đa 25 MB.");
  if (!/\.(pdf|xlsx|xls)$/i.test(file.name)) throw new Error("Hỗ trợ tệp báo giá PDF, XLS và XLSX.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if (/\.pdf$/i.test(file.name)) {
    if (mapping) throw new Error("Chọn cột thủ công chỉ áp dụng cho tệp Excel.");
    if (!new TextDecoder().decode(bytes.subarray(0,1024)).includes("%PDF-")) throw new Error("Tệp PDF không hợp lệ.");
    return (await import("./import-pdf")).readQuotePdf(bytes,ocr);
  }
  return readSheet(file,bytes,mapping);
}
