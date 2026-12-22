import { expect, it } from "vitest";
import { parseRules } from "../../src/features/coordination/quality-form";

const example = { minimum:"90", origin:"0 2.3 -4", angle:"0", grids:"A\n1", elevations:"0\n3.6", toleranceMm:"5",
  classification:true, requirements:" IFCWALL:Pset_WallCommon.FireRating\n*:Pset_BEP.Code " };
it("preserves zeros, decimals and class-scoped properties",()=>{
  expect(parseRules(example)).toEqual({ minimum:90, origin:[0,2.3,-4], angle:0, grids:["A","1"], elevations:[0,3.6],
    toleranceMm:5, classification:true, requirements:["IFCWALL:Pset_WallCommon.FireRating","*:Pset_BEP.Code"] });
  expect(parseRules({...example,angle:"",origin:"",elevations:"",minimum:"0"})).toMatchObject({
    angle:null,origin:null,elevations:[],minimum:0,
  });
});
it("does not silently lower a threshold or drop malformed references",()=>{
  for(const patch of [{minimum:""}, {minimum:"-1"}, {minimum:"99.5"}, {angle:"NaN"}, {origin:"0 0"},
    {elevations:"3.4\n3.4"},{requirements:"IFCWALL:FireRating"},{grids:"A\nA"},{origin:"1 2 3,5"}])
    expect(parseRules({...example,...patch})).toBeNull();
});
