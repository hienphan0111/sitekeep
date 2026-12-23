import {it,expect} from "vitest";
import {sourcePins,copyWithCitations,addSource} from "../../src/features/nni/assistant-context";
const source={id:"f",name:"BEP.pdf",version:2,folder:"Shared",page:3,snippet:"local excerpt"};
it("sends only distinct identifiers and versions in selection order",()=>{
  expect(sourcePins([source])).toEqual([{id:"f",version:2}]);
  expect(sourcePins([])).toBeUndefined();
  expect(addSource([source],{...source,version:5})).toEqual([source]);
  const full=Array.from({length:6},(_,i)=>({...source,id:String(i)}));
  expect(addSource(full,source)).toEqual(full);
});
it("keeps citation numbers and the original file/version when copying a draft",()=>{
  const result=copyWithCitations("Draft [2]",[source,{...source,name:"IR.pdf"}],"Sources","Page");
  expect(result).toContain("[2] IR.pdf · V2 · Page 3");
  expect(result).not.toContain("local excerpt");
});
