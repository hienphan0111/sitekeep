import { describe, it, expect } from "vitest";
import { synthesis, compose, searchClauses } from "../../src/modules/documents/synthesis.js";
const hits=[{ref:1,snippet:"Cao độ +3.6"},{ref:3,snippet:"Hồ sơ BEP"}];
describe("project evidence",()=>{
  it("cites only permitted source numbers and rejects model supplied inline references",()=>{
    const response=(text:string,refs:number[])=>synthesis(JSON.stringify({points:[{text,refs}]}),hits);
    expect(response("Cần kiểm tra",[1,3])).toBe("Cần kiểm tra [1] [3]");
    expect(response("Cần kiểm tra",[2])).toBeUndefined();
    expect(response("Cần kiểm tra [2]",[1])).toBeUndefined();
    expect(response("Thiếu nguồn",[])).toBeUndefined();
    expect(synthesis('{"points":[]}',hits)).toBeNull();
    expect(synthesis("bad",hits)).toBeUndefined();
  });
  it("separates instructions from excerpts and caps search breadth",()=>{
    expect(compose("rfi","Làm rõ cao độ",hits,["Bản nào?"])).toContain("Bản nào?");
    expect(searchClauses("EIR; BEP; tầng 3; vùng khác")).toEqual(['"EIR"','"BEP"','"tầng" "3"']);
    expect(searchClauses("EIR; EIR")).toEqual(['"EIR"']);
  });
});
