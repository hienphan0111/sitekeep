import {describe,it,expect} from "vitest";
import {roundDong,machineAmount,shiftBreakdown,ledgerTotals,freezeEstimate} from "../src/coordination/costing.js";
describe("project estimate formulas",()=>{
  it("rounds half-dong ties without rounding intermediate prices",()=>{
    expect(roundDong(0.145*100)).toBe(15);
    expect(roundDong(14.49999)).toBe(14);
    expect(roundDong(120000000000001)).toBe(120000000000001);
    expect(roundDong(-1.5)).toBe(-2);
  });
  const machine={cost:120000000,shifts:240,salvageThreshold:30000000,salvage:10,depreciation:12,
    repair:4,other:2,fuel:"Oil",fuelUnit:"l",usage:5,fuelPrice:20000,factor:1.03,operators:2,wage:300000};
  it("uses the residual rate at the threshold and only applies the fuel factor to energy",()=>{
    expect(shiftBreakdown(machine)).toMatchObject({depreciation:54000,repair:20000,other:10000,fuel:103000,labor:600000});
    expect(machineAmount(machine)).toBe(787000);
    expect(machineAmount({...machine,salvageThreshold:machine.cost})).toBe(787000);
    expect(machineAmount({...machine,salvageThreshold:machine.cost+1})).toBe(793000);
    expect(machineAmount({...machine,shifts:0})).toBeNull();
  });
  const group={id:"g",name:"Group",overhead:10,other:2,profit:5,vat:10,temporary:1,reference:null,versionId:null};
  const part={id:"p",name:"Mat",code:"T",kind:"material" as const,unit:"m",source:"manual" as const,
    price:100 as number|null,freight:10,note:"",date:"",sheet:"",row:0,versionId:null,supplier:""};
  const work={id:"w",code:"C",name:"Install",unit:"m",quantity:3,row:0,group:"g",
    parts:[{input:"p",usage:2,factor:1.1}],extra:{material:5,equipment:0,labor:0,machine:0}};
  it("freezes source identities and group percentages, with adjustments after costs",()=>{
    const content=freezeEstimate({groups:[group],prices:[part],works:[work]});
    expect(content).not.toBeNull();
    const base=ledgerTotals(content!)!;
    expect(base.total).toBe(Math.round(762.3*1.12*1.05*1.1*1.01));
    expect(ledgerTotals({...content!,adjustment:-20})!.total).toBe(base.total-20);
    expect(ledgerTotals({...content!,adjustment:-2000})).toBeNull();
    expect(ledgerTotals({...content!,lines:[...content!.lines,...content!.lines]})).toBeNull();
    expect(ledgerTotals({...content!,lines:[]})).toBeNull();
    expect(freezeEstimate({groups:[group],prices:[{...part,price:null}],works:[work]})).toBeNull();
    expect(freezeEstimate({groups:[group],prices:[part],works:[{...work,quantity:null}]})).toBeNull();
  });
});
