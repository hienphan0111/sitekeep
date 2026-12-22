import { describe, expect, it } from "vitest";
import type { IndexFile } from "../../src/jobs/version-index.js";
import { ModelIndex } from "../../src/model/model-index.js";
import type { BoqConfig, BoqRate } from "@sitekeep/shared";
import { calculateBoq, type BoqSource } from "../../src/coordination/boq-engine.js";

const wall = "0MqWall000000000000001";
const door = "0MqDoor000000000000001";
const pipe = "2PipeAaaaaaaaaaaaaaaB2";
const slab = "0MqSlab000000000000001";

function fixture(): IndexFile {
  return {
    v: 2, ambiguousGuids: [],
    elements: { [wall]: ["IfcWall","T01","w"], [door]: ["IFCDOOR","D01","d"] },
    storeys: [{ name: "L01", elevation: 0 }],
    details: { [wall]: [1,0,0,1,"origin",[]], [door]: [2,0,-1,-1,"origin",[]] },
    keys: [], vals: ["Tường T200","Bê tông"],
    meshQV: 2, meshQ: {}, measure: {
      [wall]: [3,15,5,3,0.2,3,"sweep"],
      [door]: [null,2,2,1,0.25,null,null],
    },
  };
}

function source(file=fixture(), elementCount:number|null=Object.keys(file.elements).length): BoqSource {
  return { index: ModelIndex.of(structuredClone(file)), elementCount };
}

function rate(code:string, unit:BoqRate["unit"], price:number|null): BoqRate {
  return { code, name:code, unit, price, source:"test" };
}

function rule(code:string, ifcClass:string, type="", material="") {
  return {code,ifcClass,type,material};
}

function config(): BoqConfig {
  return {
    revision:1, rates:[rate("TW","volume",1_000_000),rate("DO","count",200_000)],
    rules:[rule("TW","WALL"),rule("DO","IFCDOOR")], overrides:[], readers:[], budget:null,
  };
}

describe("IFC work item pricing",()=>{
  it("uses SI quantities and a single price book for both versions",()=>{
    const edited=fixture();
    edited.measure![wall]![0]=3.6;
    const { before,after,delta }=calculateBoq(config(),source(),source(edited));
    expect(before).toMatchObject({total:3_200_000, subtotal:3_200_000, pricedCount:2, incomplete:false});
    expect(after.lines).toEqual([
      {...rate("DO","count",200_000),count:1,quantity:1,amount:200_000},
      {...rate("TW","volume",1_000_000),count:1,quantity:3.6,amount:3_600_000},
    ]);
    expect(after.total).toBe(3_800_000);
    expect(delta).toBe(600_000);
  });

  it("can measure a single version without a comparison delta or IFC summary",()=>{
    const report=calculateBoq(config(),null,source(fixture(),null));
    expect(report).toMatchObject({before:null,delta:null,after:{incomplete:false,total:3_200_000}});
    expect(report.after.elements.find(e=>e.guid===wall)).toMatchObject({
      name:"T01",ifcClass:"IfcWall",storey:"L01",type:"Tường T200",material:"Bê tông",
      code:"TW",quantity:3,issue:null,manual:false,
    });
  });

  it("keeps raw SI measures available before any work codes are assigned",()=>{
    const draft={...config(),rates:[],rules:[]};
    const {after}=calculateBoq(draft,null,source());
    expect(after).toMatchObject({incomplete:false,total:null,subtotal:0,pricedCount:0,lines:[]});
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({
      volume:3,area:15,length:3,lengthFrom:"sweep",code:null,issue:"unmapped",quantity:null,
    });
  });

  it("matches normalized text and gives priority to the most specific rule",()=>{
    const book=config();
    book.rates.push(rate("W2","area",100),rate("W3","length",5));
    book.rules.push(rule("W2","IfcWall"," TƯỜNG T200 "),rule("W3","ifcwall","Tường T200","BÊ TÔNG".normalize("NFD")));
    const {after}=calculateBoq(book,null,source());
    expect(after.total).toBe(200_015);
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({code:"W3",quantity:3,issue:null});
    book.rules.pop();
    expect(calculateBoq(book,null,source()).after.total).toBe(201_500);
  });

  it("blocks specificity ties until an explicit override disambiguates them",()=>{
    const book=config();
    book.rates.push(rate("W2","area",100));
    book.rules.push(rule("TW","IfcWall","Tường T200"),rule("W2","IfcWall","","Bê tông"));
    const {after}=calculateBoq(book,null,source());
    expect(after).toMatchObject({total:null,subtotal:200_000,pricedCount:1});
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({issue:"ambiguous",code:null});
    book.overrides.push({guid:wall,code:"W2"});
    const priced=calculateBoq(book,null,source()).after;
    expect(priced.total).toBe(201_500);
    expect(priced.elements.find(e=>e.guid===wall)).toMatchObject({quantity:15,code:"W2",manual:true,issue:null});
  });

  it("does not count the same code twice when two compatible rules point to it",()=>{
    const book=config();
    book.rules.push(rule("TW","IfcWall","Tường T200"),rule("TW","IfcWall","","Bê tông"));
    expect(calculateBoq(book,null,source()).after.total).toBe(3_200_000);
  });
});

describe("BOQ scope and coverage",()=>{
  it("captures partial source coverage separately from unmapped codes",()=>{
    for (const count of [1,3]) {
      const {before,after,delta}=calculateBoq(config(),source(),source(fixture(),count));
      expect(before?.total).toBe(3_200_000);
      expect(after).toMatchObject({total:null,subtotal:3_200_000,incomplete:true,pricedCount:2});
      expect(delta).toBeNull();
    }
    const blank=source({v:2, elements:{},ambiguousGuids:[]});
    expect(calculateBoq(config(),null,blank).after).toMatchObject({total:null,incomplete:true});
  });

  it("removes duplicate IDs from both ledgers, retaining a diagnostic row",()=>{
    const file=fixture();
    file.ambiguousGuids=[door];
    const bad="0000000000000000000000";
    file.elements[bad]=["IfcDoor","X","x"];
    file.elements["bad-id"]=["IfcDoor","Y","y"];
    const book=config();
    book.overrides=[{guid:door,code:"TW"}];
    const {before,after,delta}=calculateBoq(book,source(),source(file));
    for (const side of [before!,after]) {
      expect(side.lines).toHaveLength(1);
      expect(side).toMatchObject({total:null,subtotal:3_000_000,pricedCount:1});
      expect(side.elements.find(e=>e.guid===door)).toMatchObject({
        issue:"duplicate",area:null,code:null,quantity:null,manual:false,
      });
    }
    expect(after.elements.filter(e=>e.issue==="duplicate")).toHaveLength(3);
    expect(delta).toBeNull();
  });

  it("disallows exact totals on older indexes without duplicate detection",()=>{
    const file=fixture();
    delete file.ambiguousGuids;
    expect(calculateBoq(config(),null,source(file)).after).toMatchObject({total:null,incomplete:true});
  });

  it("excludes unrelated elements in a change request, allowing an empty side for a removal or addition",()=>{
    const a=fixture(), b=fixture();
    delete b.elements[door];
    const selected=new Set([door]);
    const removed=calculateBoq(config(),source(a),source(b),selected);
    expect(removed.before?.total).toBe(200_000);
    expect(removed.after).toEqual({elements:[],lines:[],incomplete:false,total:0,subtotal:0,pricedCount:0});
    expect(removed.delta).toBe(-200_000);
    expect(calculateBoq(config(),source(b),source(a),selected).delta).toBe(200_000);
    expect(calculateBoq(config(),source(b),source(a),new Set([pipe])).delta).toBeNull();
    expect(calculateBoq(config(),source(b),source(a),new Set([door,pipe])).after.incomplete).toBe(true);
    expect(calculateBoq(config(),source(b),source(a),new Set()).after.total).toBeNull();
  });

  it("does not infer an added item if it is missing from an incomplete source",()=>{
    const a=fixture();
    delete a.elements[door];
    const report=calculateBoq(config(),source(a,2),source(),new Set([door]));
    expect(report.before).toMatchObject({incomplete:true,total:null});
    expect(report.delta).toBeNull();
  });
});

describe("BOQ arithmetic and unavailable quantities",()=>{
  it("rounds SI at six decimal places then rounds the work item amount once to whole VND",()=>{
    const book=config();
    book.rates[0]!.price=100;
    const file=fixture();
    file.measure![wall]![0]=1.0049996;
    file.measure![wall]![1]=0.0001245;
    const one=calculateBoq(book,null,source(file)).after;
    expect(one.elements.find(e=>e.guid===wall)).toMatchObject({volume:1.005,area:0.000125});
    expect(one.lines.find(l=>l.code==="TW")).toMatchObject({quantity:1.005,amount:101});
    file.elements[slab]=["IfcWall",null,"s"];
    file.measure![slab]=[0.005,1,1,1,1,null,null];
    const both=calculateBoq(book,null,source(file)).after;
    expect(both.lines.find(l=>l.code==="TW")).toMatchObject({quantity:1.01,amount:101});
    expect(both.total).toBe(200_101);
  });

  it("never prices partial lines when a measurement is missing",()=>{
    const a=fixture();
    a.elements[pipe]=["IFCPIPESEGMENT","P1","p"];
    a.measure![pipe]=[null,2,3,0.5,0.5,3.5,"axis"];
    const book=config();
    book.rules.push(rule("TW","pipesegment"));
    const {before,after,delta}=calculateBoq(book,source(),source(a));
    expect(before?.total).toBe(3_200_000);
    expect(after.lines.find(l=>l.code==="TW")).toMatchObject({quantity:null,amount:null,count:2});
    expect(after.elements.find(e=>e.guid===pipe)).toMatchObject({issue:"unmeasured",length:3.5,lengthFrom:"axis"});
    expect(after).toMatchObject({total:null,subtotal:200_000,pricedCount:1});
    expect(delta).toBeNull();
  });

  it("distinguishes an explicit zero rate from an absent rate",()=>{
    const book=config();
    book.rates[0]!.price=null;
    const report=calculateBoq(book,null,source());
    expect(report.after.lines.find(l=>l.code==="TW")).toMatchObject({quantity:3,amount:null});
    expect(report.after.elements.find(e=>e.guid===wall)?.issue).toBe("unpriced");
    expect(report.after.total).toBeNull();
    book.rates[0]!.price=0;
    expect(calculateBoq(book,null,source()).after).toMatchObject({total:200_000,pricedCount:2});
  });

  it.each([NaN,-1,Infinity,null])("withholds non-measure values (%s)",quantity=>{
    const file=fixture();
    file.measure![wall]![0]=quantity;
    const side=calculateBoq(config(),null,source(file)).after;
    expect(side.elements.find(e=>e.guid===wall)).toMatchObject({issue:"unmeasured",quantity:null,volume:null});
    expect(side.total).toBeNull();
  });

  it("never falls back to stale SI data or assumes the price of an unknown manual code",()=>{
    const file=fixture();
    file.meshQV=1;
    const book=config();
    book.overrides=[{guid:door,code:"OLD"}];
    const {after}=calculateBoq(book,null,source(file));
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({volume:null,issue:"unmeasured"});
    expect(after.elements.find(e=>e.guid===door)).toMatchObject({code:null,manual:true,issue:"unmapped"});
    expect(after).toMatchObject({total:null,subtotal:0,pricedCount:0});
  });

  it("avoids overflow of an individual VND line or an aggregated subtotal",()=>{
    const book=config();
    book.rates[0]!.price=Number.MAX_SAFE_INTEGER;
    const overflow=calculateBoq(book,null,source()).after;
    expect(overflow).toMatchObject({total:null,subtotal:200_000,pricedCount:1});
    expect(overflow.lines.find(l=>l.code==="TW")).toMatchObject({quantity:3,amount:null});
    expect(overflow.elements.find(e=>e.guid===wall)?.issue).toBe("overflow");
    book.rates[0]!.price=3_000_000_000_000_000;
    book.rates[1]!.price=100_000_000_000_000;
    const oversum=calculateBoq(book,null,source()).after;
    expect(oversum).toMatchObject({total:null,subtotal:null,pricedCount:2});
    expect(oversum.lines.every(l=>Number.isSafeInteger(l.amount))).toBe(true);
  });

  it("never serializes an unrepresentable quantity as a valid price",()=>{
    const file=fixture();
    file.measure![wall]![0]=Number.MAX_VALUE;
    const {after}=calculateBoq(config(),null,source(file));
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({volume:null,quantity:null,issue:"overflow"});
    expect(after).toMatchObject({total:null,subtotal:200_000,pricedCount:1});
  });

  it("shares one rate revision while reassigning each side independently from its actual material",()=>{
    const changed=fixture();
    changed.vals![1]="Gạch";
    const book=config();
    book.rates.push(rate("G","area",400_000));
    book.rules.push(rule("G","Wall","","Gạch"));
    const comparison=calculateBoq(book,source(),source(changed),new Set([wall]));
    expect(comparison.before?.lines).toMatchObject([{code:"TW",amount:3_000_000}]);
    expect(comparison.after.lines).toMatchObject([{code:"G",quantity:15,amount:6_000_000}]);
    expect(comparison.delta).toBe(3_000_000);
    book.overrides=[{guid:wall,code:"TW"}];
    expect(calculateBoq(book,source(),source(changed),new Set([wall])).delta).toBe(0);
  });

  it("keeps trusted SI observations independent from model-local units and preserves a real zero",()=>{
    const file=fixture();
    file.units={length:0.001,area:1e-6,volume:1e-9};
    file.measure![wall]=[0,0,0,0,0,0,"axis"];
    const {after,delta}=calculateBoq(config(),source(),source(file));
    expect(after.elements.find(e=>e.guid===wall)).toMatchObject({volume:0,quantity:0,issue:null});
    expect(after).toMatchObject({total:200_000,pricedCount:2});
    expect(delta).toBe(-3_000_000);
  });

  it("recognizes quantity overflow even at a zero unit price",()=>{
    const file=fixture();
    file.measure![wall]![0]=4_900_000_000;
    file.measure![door]![0]=4_900_000_000;
    const book=config();
    book.rates[0]!.price=0;
    book.overrides=[{guid:door,code:"TW"}];
    const {after}=calculateBoq(book,null,source(file));
    expect(after.lines).toMatchObject([{quantity:null,amount:null}]);
    expect(after.elements.map(e=>e.issue)).toEqual(["overflow","overflow"]);
    expect(after.total).toBeNull();
  });
});
