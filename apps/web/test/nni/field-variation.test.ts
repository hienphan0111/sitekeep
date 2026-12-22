import {expect,it} from "vitest";
import type {CostLine,FieldLine} from "@sitekeep/shared";
import {budgetPosition,impactRows,budgetItems,earliestChange} from "../../src/features/estimate/field-variation";

const line:FieldLine={id:"a",group:"g",code:"M1",name:"Sơn",unit:"m²",rate:50000,quantity:6,original:8,accepted:4};
const extra:CostLine={id:"c",group:"h",code:"M1",name:"Lát",unit:"m²",rate:100000,quantity:3};
it("keeps the original quantity for reduced work, and includes new lines in a separate scope",()=>{
  const prices=[line,{...line,id:"b",code:"X",original:0,quantity:1}];
  const rows=budgetItems(prices);
  expect(rows[0]).toMatchObject({id:"a",original:8,quantity:6,delta:-2,accepted:4,remaining:2,direct:300000});
  expect(rows[1]).toMatchObject({original:0,quantity:1,delta:1,direct:50000});
  expect(prices[0]).toEqual(line);
});
it("merges only by line identity and shows signed quantities and direct deltas on existing and added work",()=>{
  const change={changes:[{id:"a",quantity:-2}],additions:[extra]};
  const rows=impactRows([line,{...line,id:"b"}],change);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({id:"a",quantity:-2,direct:-100000,group:"g",added:false});
  expect(rows[1]).toMatchObject({id:"c",quantity:3,direct:300000,group:"h",added:true});
  expect(line.quantity).toBe(6);
});
it("avoids binary tails when presenting changed quantities",()=>{
  expect(budgetItems([{...line,quantity:0.3,original:0.2,accepted:0.1}])[0]).toMatchObject({delta:0.1,remaining:0.2});
});
it("distinguishes an unset cap from a zero cap and shows overruns without dividing by zero",()=>{
  expect(budgetPosition(null,10)).toEqual({margin:null,ratio:null});
  expect(budgetPosition(0,10)).toEqual({margin:-10,ratio:null});
  expect(budgetPosition(100,120)).toEqual({margin:-20,ratio:1.2});
  expect(budgetPosition(100,0)).toEqual({margin:100,ratio:0});
});
it("takes only approved certificates and variations into account when suggesting the change date",()=>{
  const events=[
    {status:"draft",kind:"variation",date:"2027-06-19"},
    {status:"approved",kind:"variation",date:"2027-02-03"},
    {status:"rejected",kind:"variation",date:"2027-03-07"},
    {status:"approved",kind:"payment",date:"2027-07-05"},
    {status:"approved",kind:"certificate",date:"2027-02-10"},
  ] as const;
  expect(earliestChange("2027-01-01",events)).toBe("2027-02-10");
  expect(earliestChange("2027-01-01",[])).toBe("2027-01-01");
});

it("shows high precision residuals in the same way as period certificates",()=>{
  const [row]=budgetItems([{...line,quantity:0.123456789,original:0.123456789,accepted:0.123456}]);
  expect(row.remaining).toBe(0.000000789);
});
