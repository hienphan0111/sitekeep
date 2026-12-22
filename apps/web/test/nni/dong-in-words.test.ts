import {expect,it} from "vitest";
import {dongInWords} from "../../src/features/estimate/dong-in-words";

it("prints whole VND, including zero, gaps and repeated billions",()=>{
  expect(dongInWords(0)).toBe("Không đồng");
  expect(dongInWords(3050000)).toBe("Ba triệu không trăm năm mươi nghìn đồng");
  expect(dongInWords(1021)).toBe("Một nghìn không trăm hai mươi mốt đồng");
  expect(dongInWords(1000000000000015)).toBe("Một triệu tỷ không trăm mười lăm đồng");
  expect(dongInWords(101105)).toBe("Một trăm lẻ một nghìn một trăm lẻ năm đồng");
  expect(()=>dongInWords(0.01)).toThrow();
  expect(()=>dongInWords(Number.MAX_SAFE_INTEGER+1)).toThrow();
});
