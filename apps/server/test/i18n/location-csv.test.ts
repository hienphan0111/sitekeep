import { expect, it } from "vitest";
import { parseLocationCsv } from "../../src/locations/routes.js";

it.each([
  "Mã; Tên; Loại; Mã cha; Km bắt đầu; Km kết thúc; Thứ tự",
  "Code;Name;Type;Parent code;Km start;Km end;Order",
  "Kod;Ad;Tip;Üst kod;Km başlangıç;Km bitiş;Sıra",
])("reads all location columns regardless of interface language (%s)", (header) => {
  const result = parseLocationCsv(`${header}\nA1;Khối A;Nhà;DA;1+000;1+500;2`, "vi");
  expect(result.errors).toEqual([]);
  expect(result.rows).toMatchObject([
    { code: "A1", name: "Khối A", type: "Nhà", parentCode: "DA", kmStart: 1, kmEnd: 1.5, sortOrder: 2 },
  ]);
});
