import { describe, it, expect } from "vitest";
import { noteFor, sheetFor, fields } from "../../src/features/nni/report";
import { read, utils } from "xlsx";

describe("NNI issue forms and register", () => {
  it("does not mix material fields into a clarification or a generic review", () => {
    const values = { material:"Ống HDPE", location:"Tầng 3", question:"  Cao độ? " };
    expect(noteFor("RFI", values, "Ghi chú", k=>k)).toBe("location · Tầng 3\nquestion · Cao độ?\nGhi chú");
    expect(noteFor("", values, "Ghi chú", k=>k)).toBe("Ghi chú");
    expect(Object.keys(fields)).toEqual(["RFI","MA","MS","IR"]);
    expect(noteFor("MA",values,"",k=>k)).toContain("Ống HDPE");
  });
  it("writes Vietnamese text, preserves numeric counts and treats formulas as plain text", async () => {
    const data = await sheetFor("NNI-CDE","DA01",["Phiếu","Tên","Tệp"],[["#42","=1+1",2],["#43","Cốt thép",1]]);
    const book = read(data);
    const s = book.Sheets[book.SheetNames[0]!]!;
    expect(s.B4?.f).toBeUndefined();
    expect(s.B4?.v).toBe("=1+1");
    expect(s.C4?.v).toBe(2);
    expect(utils.sheet_to_csv(s)).toContain("Cốt thép");
  });
});

it("adds the complete change log as a second worksheet without executing IFC text",async()=>{
  const file=await sheetFor("IFC","DA01",["Count"],[[1]],[{title:"Cấu kiện",headers:["Field","Change"],rows:[["=2+2",0.6]]}]);
  const book=read(file);
  expect(book.SheetNames).toEqual(["NNI-CDE","Cấu kiện"]);
  const sheet=book.Sheets["Cấu kiện"]!;
  expect(sheet.A4?.v).toBe("=2+2");
  expect(sheet.A4?.f).toBeUndefined();
  expect(sheet.B4?.v).toBe(0.6);
  expect(sheet["!autofilter"]?.ref).toBe("A3:B4");
});

it("keeps long translated cost headings intact and gives each report tab a distinct valid name",async()=>{
  const names=["Dòng và đơn giá theo hợp đồng sau phát sinh","Dòng và đơn giá theo hợp đồng sau phát sinh 2",
    "NNI-CDE","kỳ [1]/2: nợ ?","KỲ [1]/2: NỢ ?"];
  const data=await sheetFor("Cost","DA",["Value"],[[10]],names.map(title=>({title,headers:["Item"],rows:[[1]]})));
  const book=read(data);
  expect(new Set(book.SheetNames.map(s=>s.toLowerCase())).size).toBe(6);
  for(const [index,name] of book.SheetNames.slice(1).entries()){
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[\[\]:\\/?*]/);
    expect(book.Sheets[name]!.A1.v).toBe(names[index]);
  }
});
