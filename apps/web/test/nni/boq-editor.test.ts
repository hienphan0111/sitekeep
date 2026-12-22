import { expect, it } from "vitest";
import { parseDong, unitOf, editBook, importRows, saveBook, suggestRows } from "../../src/features/coordination/boq-editor";

it("keeps unknown prices apart from zero and refuses unsafe or fractional VND", () => {
  expect(parseDong("  ", 10000000)).toBeNull();
  expect(parseDong("0", 10000000)).toBe(0);
  expect(parseDong(" 1250000 ", 10000000)).toBe(1250000);
  expect(parseDong("1.250.000", 10000000)).toBe(1250000);
  for (const value of ["10000001", "1,25", "0.99", "-2", "3e3", "=1+1", "1,000.00", "1.23.456", "2.4567"]) {
    expect(parseDong(value, 10000000)).toBeUndefined();
  }
  expect(parseDong("9007199254740992", Number.MAX_SAFE_INTEGER)).toBeUndefined();
});

it("accepts Vietnamese unit names from spreadsheets and rejects unsupported conversions", () => {
  expect(unitOf(" Cái ")).toBe("count");
  expect(unitOf("m")).toBe("length");
  expect(unitOf("M²")).toBe("area");
  expect(unitOf("m3")).toBe("volume");
  expect(unitOf("kg")).toBeUndefined();
});

const guid="3vB2YO$MX4xv5uCqZZG0A1";
const original={revision:3,rates:[],rules:[],overrides:[],budget:null,readers:[]};
it("adds rates and optional IFC mappings while keeping the pasted row number",()=>{
  const draft=editBook(original);
  const added=importRows(draft,"A.01\tCột bê tông\tm³\t1.250.000\tBáo giá\tIfcColumn\tC25\tBT\r\nB-1\tỐng\tm\t\r\n");
  expect(added).not.toHaveProperty("error");
  if ("error" in added) throw Error(added.error);
  const result=saveBook(added.draft);
  expect(result).toMatchObject({revision:3,rates:[{code:"A.01",price:1250000,unit:"volume"},{code:"B-1",price:null,unit:"length"}],
    rules:[{ifcClass:"IfcColumn",type:"C25",material:"BT",code:"A.01"}]});
  expect(original.rates).toHaveLength(0);
  expect(draft.rates).toHaveLength(0);
});
it("rejects an entire import when there are invalid columns, duplicate or malformed codes or unsupported units",()=>{
  const draft=editBook(original);
  const first="M1\tTường\tm2\t0\t\tIfcWall\n\n";
  for(const [line,error] of [
    ["m1\tCửa\tcái\t", "duplicateCode"],["=1+1\tTường\tm\t0","invalidCode"],
    ["A\tSàn\tm²","invalidColumns"],["A\tCửa\tkg\t0","invalidUnit"],
    ["A\tSàn\tm²\t0\t\tWall","duplicateRule"],["A\tSàn\tm²\t=1+1","invalidPrice"],
    ["A\tSàn\tm²\t1\t\t\tM100","invalidRule"],
  ]) expect(importRows(draft,first+line)).toMatchObject({row:3,error});
  expect(draft.rates).toHaveLength(0);
});
it("updates references on code rename and preserves overrides outside the current model selection",()=>{
  const draft=editBook({...original,rates:[{code:"A",name:"Cửa",unit:"count",price:0,source:""}],
    rules:[{code:"A",ifcClass:"DOOR",type:"",material:""}],overrides:[{guid,code:"A"}]});
  draft.rates[0]!.code="a_02";
  expect(saveBook(draft)).toMatchObject({rates:[{code:"A_02",price:0}],rules:[{code:"A_02"}],overrides:[{guid,code:"A_02"}]});
  draft.budget="2.500.000";
  expect(saveBook(draft)).toMatchObject({budget:2500000});
  draft.budget="-100";
  expect(saveBook(draft)).toMatchObject({error:"invalidBudget"});
});
it("suggests a single code per class without invented prices or replacing an existing rule",()=>{
  const added=suggestRows(editBook(original),["IfcWall","SLAB","wall","IFCSLAB"]);
  if ("error" in added) throw Error(added.error);
  expect(saveBook(added.draft)).toMatchObject({rates:[{code:"WALL",unit:"count",price:null},{code:"SLAB",unit:"count",price:null}]});
  expect(suggestRows(added.draft,["IfcWall","SLAB"])).toMatchObject({n:0});
});

it("matches Unicode IFC rules after accent normalization and excludes malformed class suggestions",()=>{
  const rows="C1\tSàn\tm²\t1\t\tIfcSlab\tDầm\tBê tông\nC2\tSàn\tm²\t1\t\tSLAB\t"+"dầm\tBê tông".normalize("NFD");
  expect(importRows(editBook(original),rows)).toMatchObject({error:"duplicateRule",row:2});
  expect(suggestRows(editBook(original),["IFC_","IfcWall"])).toMatchObject({n:1});
});

it("omits inactive readers even if an earlier configuration contained them",()=>{
  const draft=editBook({...original,admin:true,readers:["active","inactive"],members:[{id:"active",name:"An",company:null}]});
  expect(saveBook(draft)).toMatchObject({readers:["active"]});
});
