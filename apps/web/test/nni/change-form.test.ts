import { expect, it } from "vitest";
import { signedEstimate, toggleFiltered, affectedDisciplines } from "../../src/features/coordination/change-form";

it("keeps unknown cost or time separate from a zero estimate", () => {
  expect(signedEstimate("  ", 365)).toBeNull();
  expect(signedEstimate("0", 365)).toBe(0);
  expect(signedEstimate("+5", 365)).toBe(5);
  expect(signedEstimate(" -1250000 ", 2000000)).toBe(-1250000);
  for (const text of ["1e3", "0.1", "-366", "1,125", "20 000", "-", "NaN"]) {
    expect(signedEstimate(text, 365)).toBeUndefined();
  }
  expect(signedEstimate("9007199254740992", Number.MAX_SAFE_INTEGER)).toBeUndefined();
});

it("preserves selections outside the filter and clears only the filtered subset", () => {
  const before = ["outside", "a"];
  const next = toggleFiltered(before, ["a", "b", "b"], 3);
  expect(next).toEqual(["outside", "a", "b"]);
  expect(toggleFiltered(next!, ["a", "b"], 3)).toEqual(["outside"]);
  expect(before).toEqual(["outside", "a"]);
});

it("rejects an oversized group, never silently truncating it", () => {
  expect(toggleFiltered(["a"], ["b", "c"], 2)).toBeNull();
});

it("includes the original and the new discipline of transferred elements", () => {
  const rows = [
    {guid:"a",before:{discipline:"A"},after:{discipline:"S"}},
    {guid:"b",before:{discipline:"E"},after:null},
    {guid:"c",before:null,after:{discipline:"P"}},
  ] as const;
  expect(affectedDisciplines(rows, ["a","b"])).toEqual(["A","S","E"]);
});
