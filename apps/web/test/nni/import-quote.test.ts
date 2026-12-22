import { describe, expect, it } from "vitest";
import { utils, write } from "xlsx";
import { parseQuotePrice, parseQuoteTables, readQuotation } from "../../src/features/estimate/import-quote";
import { completeQuotePages,extractQuotePages } from "../../src/features/estimate/import-pdf";

describe("supplier price extraction",()=>{
  it("keeps fractional prices, localized separators, blanks and genuine zeros distinct",()=>{
    for (const [input,expected] of [
      [123.45,123.45],["12.345,60 đ",12345.6],["1,230,000 VND",1230000],["2 159,9037",2159.9037],
      [" 0 ",0],["1.200.000",1200000],["12500.25",12500.25],["1,234.50",1234.5],["12,5",12.5],
      ["",null],["USD 200",null],["1.000/đôi",null],["liên hệ",null],["-2",null],[false,null],[null,null],
      ["=2+2",null],["10%",null],[Infinity,null],["0,005",0.005],
    ] as const) expect(parseQuotePrice(input),String(input)).toBe(expected);
  });

  it("reads the monthly source only without confusing VAT, other estimate sheets or repeated item numbers",()=>{
    const {rows,warnings}=parseQuoteTables([
      {sheet:"Giá tháng",data:[
        ["Báo giá"],[],[],["STT","Mã số","Tên vật tư","Đơn vị","Giá gốc","Giá tháng\n(đ)","Hệ số","Chính","Giá sau VAT","Mã chuẩn","Ghi chú, Nguồn gốc xuất xứ"],
        ["I",null,"VẬT LIỆU"],[1,"A.01","Gạch đỏ","m²",0,1000,1,true,1100,"Gach","NCC 1"],[2,"A.01","Gạch trắng","m²",0,1200],
        ["II",null,"NHÂN CÔNG"],[1,"NC01","Tổ A","công",0,345000],
        ["III",null,"MÁY THI CÔNG"],[1,"M01","Máy ủi","ca",0,400000.5],
      ]},
      {sheet:"Đơn giá chi tiết",data:[["Mã","Tên","Đơn vị","Đơn giá"],["G1","Gạch","m²",500]]},
    ]);
    expect(rows.map(r=>[r.kind,r.price,r.row])).toEqual([["material",1000,6],["material",1200,7],["labor",345000,9],["machine",400000.5,11]]);
    expect(rows[0]).toMatchObject({sheet:"Giá tháng",code:"A.01",unit:"m²",name:"Gạch đỏ",note:"NCC 1"});
    expect(warnings.join(" ")).toContain("trùng");
  });

  it("reads the completed labor and machine price rather than component costs when those tables are standalone",()=>{
    const {rows}=parseQuoteTables([
      {sheet:"Nhân công",data:[["STT","Mã số","Tên nhân công","Đơn vị",null,"Đơn giá NC bình quân",...Array(13),"Đơn giá\nnhân công\n(đ/công)"],
        [1,"NC","Thợ bậc 3","công",null,100,...Array(13),300]]},
      {sheet:"Máy",data:[["STT","Mã số","Tên máy và thiết bị thi công","Đơn vị","Nguyên giá",null,null,"Đơn giá",null,null,"Chi phí (đ)"],
        [1,"M","Máy đóng cọc","ca",10000,null,null,800,null,null,900], [null,null,"- Dầu","lít",null,null,null,111,null,null,222]]},
    ]);
    expect(rows.map(r=>[r.price,r.kind])).toEqual([[300,"labor"],[900,"machine"]]);
  });

  it("recognizes equipment and avoids footer totals or inventing unavailable prices",()=>{
    const {rows}=parseQuoteTables([{sheet:"Báo giá",data:[
      ["Báo giá thiết bị"],["STT","Mã hàng","Tên thiết bị","ĐVT","SL","Đơn giá (VNĐ)","Thành tiền"],
      [1,"001","Tủ điện","bộ",2,"20.000",40000],[2,"002","Cảm biến","chiếc",5,0,0],[3,"003","Contactor","cái",4,"Liên hệ",50],
      ["","", "Tổng cộng", "đ",1,50000],["", "", "Thuế GTGT","đ",1,5000],
    ]}]);
    expect(rows.map(r=>[r.kind,r.code,r.price])).toEqual([["equipment","001",20000],["equipment","002",0],["equipment","003",null]]);
  });

  it("avoids guessing ambiguous VAT columns and supports explicit A1 mapping and a bounded row range",()=>{
    const table={sheet:"Giá",data:[
      ["STT","Tên sản phẩm","ĐVT","Đơn giá trước VAT","Đơn giá sau VAT"],[1,"Bộ lọc","bộ",200,220],[2,"Van","cái",100,110],
    ]};
    const result=parseQuoteTables([table]);
    expect(result.rows[0].price).toBe(200);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(parseQuoteTables([table],{sheet:"Giá",name:"B",unit:"C",price:"E",firstRow:2,lastRow:2,kind:"equipment"}).rows)
      .toEqual([{code:"",name:"Bộ lọc",unit:"bộ",price:220,kind:"equipment",row:2,sheet:"Giá",note:""}]);
  });

  it("does not apply a foreign-currency amount or a line total as a VND unit rate",()=>{
    const intro=["Tên vật tư","ĐVT","Số lượng"];
    const input=["Gạch","viên",10,500];
    const result=parseQuoteTables([{sheet:"US",data:[[...intro,"Đơn giá (USD)"],input]},
      {sheet:"Total",data:[[...intro,"Thành tiền"],input]}]);
    expect(result.rows.filter(r=>r.price!==null)).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("honors explicit resource categories and bilingual unit headings",()=>{
    const {rows}=parseQuoteTables([{sheet:"Mẫu",data:[
      ["Mã", "Tên vật tư", "ĐVT / Unit", "Đơn giá", "Nhóm"],
      ["A","Công tắc","cái","1.000 đ","TB"],["B","Lắp ráp","công",450,"NC"],["C","Máy trộn","ca",800,"M"],
    ]}]);
    expect(rows.map(r=>r.kind)).toEqual(["equipment","labor","machine"]);
  });
  it.each(["xls","xlsx"] as const)("reads %s cells in memory without evaluating formulas or converting failures to zero",async bookType=>{
    const sheet=utils.aoa_to_sheet([["Mã hàng","Tên","Đơn vị","Đơn giá","Thành tiền"],
      [12,"Sỏi","kg",0,0],[13,"Cát","m3",9,18]]);
    sheet.A2.z="0000";
    sheet.D3={t:"e",v:7,f:"1/0"};
    const book=utils.book_new();
    utils.book_append_sheet(book,sheet,"Báo giá");
    const file=new File([write(book,{type:"array",bookType})],"fixture."+bookType);
    const {rows}=await readQuotation(file);
    expect(rows).toMatchObject([{code:"0012",price:0},{code:"13",price:null}]);
  });

  it("rejects renamed text or unsupported binary formats",async()=>{
    await expect(readQuotation(new File(["<table></table>"],"list.xls"))).rejects.toThrow();
    await expect(readQuotation(new File(["fake"],"list.csv"))).rejects.toThrow();
  });
});

describe("PDF text via column positions",()=>{
  function line(y:number,items:string[]) {
    return items.flatMap((str,i)=>str ? [{str,x:[10,55,142,335,400,488,600][i],y,width:str.length*5,height:10}] : []);
  }
  it("reconstructs a table across pages and never reads the next column's totals",()=>{
    const {rows}=extractQuotePages([
      [...line(20,["STT","Mã","Tên hàng","ĐVT","SL","Đơn giá","Thành tiền"]),
        ...line(35,["1","VL1","Vật liệu A","kg","4","1.200","4.800"]),
        ...line(50,["2","VL2","Vật liệu B","kg","6","","7.200"])],
      [...line(30,["3","VL3","Vật liệu C","kg","3","2.000","6.000"]), ...line(45,["","","Tổng cộng","","","","18.000"])],
    ]);
    expect(rows.map(r=>[r.code,r.price,r.row])).toEqual([["VL1",1200,1],["VL2",null,1],["VL3",2000,2]]);
  });
  it("keeps a short left-aligned name under a centered description header",()=>{
    const spans=(y:number,items:[number,string][])=>items.map(([x,str])=>({str,x,y,width:str.length*5,height:10}));
    const page=[...spans(10,[[35,"Code"],[185,"Description"],[308,"Unit"],[350,"Qty"],[420,"Unit price"],[530,"Amount"]]),
      ...spans(30,[[35,"A1"],[110,"Pipe"],[310,"m"],[360,"15"],[435,"10,000"],[538,"150,000"]])];
    expect(extractQuotePages([page]).rows).toMatchObject([{name:"Pipe",code:"A1",unit:"m",price:10000}]);
  });
  it("preserves a wrapped product description without carrying it across pages",()=>{
    const {rows}=extractQuotePages([
      [...line(10,["STT","Mã","Tên hàng","ĐVT","SL","Đơn giá","Thành tiền"]),
        ...line(25,["1","A1","Công tắc"]),
        ...line(38,["","","hai chiều","cái","2","10.000","20.000"])],
    ]);
    expect(rows).toMatchObject([{code:"A1",name:"Công tắc hai chiều",price:10000}]);
  });
  it("locally reads only empty pages, keeps selectable text and flags uncertain OCR",async()=>{
    const spans=[...line(10,["STT","Ma","Ten hang","DVT","SL","Don gia","Thanh tien"]),
      ...line(25,["1","A1","Den led","cai","2","10.000","20.000"])];
    const {rows,warnings}=await completeQuotePages([spans,[],[],[],[],[]],async pages=>{
      expect(pages).toEqual([2,3,4,5]);
      return {pages:[{page:2,items:spans.map(s=>s.str==="DVT"?{...s,str:"BVT"}:s)}]};
    });
    expect(rows.map(r=>[r.row,r.price])).toEqual([[1,10000],[2,10000]]);
    expect(warnings.join(" ")).toContain("OCR");
    const failed=await completeQuotePages([spans,[]],async()=>{throw new Error("disabled");});
    expect(failed.rows).toHaveLength(1);
  });
  it("reports image-only pages rather than inventing numbers",()=>{
    const {rows,warnings}=extractQuotePages([[]]);
    expect(rows).toEqual([]);
    expect(warnings.join(" ")).toContain("OCR");
  });
});
