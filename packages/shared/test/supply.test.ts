import {describe,expect,it} from "vitest";
import type {InputPrice,EstimateData} from "../src/coordination/estimates.js";
import type {SupplyCommand,SupplyPayload,SupplyView} from "../src/coordination/supply.js";
import {changeSupply,previewSupply,supplyTotals,supplyDate,supplyOffers,supplyNeedsNote} from "../src/coordination/supply-engine.js";

const price:InputPrice={
  id:"base",code:"P",name:"Tile",kind:"material",unit:"m²",price:95,freight:5,
  source:"manual",supplier:"",date:"",note:"",versionId:null,sheet:"",row:0,
};
const offer:InputPrice={...price,id:"offer",name:"tile ",unit:"M2",price:105,supplier:"Seller",source:"quote",versionId:"quote"};
const data:EstimateData={
  prices:[price,offer],groups:[{id:"g",name:"Works",overhead:0,profit:0,other:0,temporary:0,vat:10,versionId:null,reference:null}],
  works:[{id:"w",code:"W",name:"Floor",group:"g",unit:"m²",quantity:5,parts:[{input:"base",factor:1,usage:2}],
    extra:{material:0,equipment:0,labor:0,machine:0},row:0}],
};
const date="2026-01-01",at="2026-01-03T00:00:00.000Z";

const blank=():SupplyView=>({admin:true,revision:0,bookRevision:1,book:data,entries:[]});
const request={kind:"request",date,code:"R",note:"",inputId:"base",quantity:10,needBy:date,source:null} as const;
const order={kind:"order",date,code:"O",note:"Accepted",requestId:"R",quantity:6,offerId:"offer",supplier:"Seller",
  price:105,freight:5,delivery:date,terms:""} as const;
const receipt={kind:"receipt",date,code:"T",note:"",orderId:"O",warehouse:"A",quantity:3} as const;
const issue={...receipt,kind:"issue",code:"I",storey:"1",zone:"East",link:null,quantity:1} as const;
const count={...receipt,kind:"count",code:"C",quantity:2,note:"Breakage"} as const;
const payment={kind:"payment",date,code:"P",note:"",orderId:"O",amount:250} as const;
function run(v:SupplyView,cmd:SupplyCommand,id="new"){
  return changeSupply(v,cmd,{id,at,by:"Alice"});
}
function apply(v:SupplyView,cmd:SupplyCommand,id?:string){
  const result=run(v,cmd,id);
  if("error" in result)throw Error(result.error);
  return result;
}
const draft=(v:SupplyView,payload:SupplyPayload)=>apply(v,{action:"save",payload},payload.code);
const approve=(v:SupplyView,id:string)=>apply(v,{action:"approve",id});
const post=(v:SupplyView,p:SupplyPayload)=>approve(draft(v,p),p.code);
const purchased=()=>post(post(blank(),request),order);
const stocked=()=>post(purchased(),receipt);

describe("supply ledger",()=>{
  it("calculates direct material consumption and keeps missing budgets distinct from zero",()=>{
    const v=blank();
    expect(supplyTotals(v)).toMatchObject({budget:1000,committed:0,paid:0,items:[{planned:10,rate:100,budget:1000,requested:0,stock:0}]});
    expect(supplyDate(v)).toBe("1900-01-01");
    expect(supplyTotals({...v,book:{...data,prices:[{...price,price:null}]}})).toMatchObject({budget:null,items:[{rate:null,warnings:["unpriced"]}]});
    expect(supplyTotals({...v,book:{...data,prices:[{...price,kind:"labor"}]}}).items).toEqual([]);
  });
  it("matches delivered offers by kind, unit and code with an exact name fallback",()=>{
    const cheaper={...offer,id:"A",price:108,freight:0};
    const offers=[offer,cheaper,{...offer,id:"b",supplier:""},{...offer,id:"c",unit:"m"},
      {...offer,id:"d",kind:"equipment" as const},{...offer,id:"e",code:"Q"},{...offer,id:"f",price:null}];
    const v={...blank(),book:{...data,prices:offers}};
    expect(supplyOffers(v,price)).toEqual([cheaper,offer]);
    const anonymous={...offer,code:""};
    expect(supplyOffers({...v,book:{...data,prices:[anonymous,{...anonymous,name:"different"}]}},{...price,code:""})).toEqual([anonymous]);
  });
  it("approves request and split orders only once, freezes prices and retains deleted material history",()=>{
    const v=draft(blank(),request);
    expect(supplyTotals(v).requests).toEqual([]);
    expect(run({...v,admin:false},{action:"approve",id:"R"})).toEqual({error:"permission"});
    const a=approve(v,"R");
    expect(a.entries[0]?.snapshot).toMatchObject({planned:10,rate:100,input:price,bookRevision:1,value:1000});
    expect(run(a,{action:"save",id:"R",payload:request})).toEqual({error:"closed"});
    const b=post(a,order);
    expect(supplyTotals(b)).toMatchObject({budget:1000,committed:660,requests:[{ordered:6,remaining:4}],
      orders:[{remaining:6,due:660}],items:[{requested:10,ordered:6,warnings:["higherPrice"]}]});
    expect(previewSupply(b,{...order,code:"O2"})).toEqual({error:"requestLimit"});
    const c=post(b,{...order,code:"O2",quantity:4});
    expect(supplyTotals(c)).toMatchObject({committed:1100,requests:[{remaining:0}],items:[{warnings:expect.arrayContaining(["overBudget"])}]});
    expect(supplyTotals({...c,book:{...data,prices:[],works:[]}})).toMatchObject({budget:null,committed:1100,items:[{budget:null,input:price}]});
    expect(b.entries[1]?.snapshot.offer).toEqual(offer);
  });
  it("validates matching live quotes at approval and requires explanations for exceptions",()=>{
    const v=post(blank(),request);
    for(const diff of [{supplier:"Another"},{price:1},{freight:4},{offerId:"base"}]){
      expect(previewSupply(v,{...order,...diff})).toEqual({error:"notMatched"});
    }
    const manual={...order,note:"",offerId:null,price:300};
    expect(run(v,{action:"save",payload:manual})).toEqual({error:"reasonRequired"});
    expect(previewSupply(v,manual)).toMatchObject({snapshot:{warnings:expect.arrayContaining(["aboveLowest","higherPrice","overBudget"])}});
    const pending=draft(v,order);
    expect(run({...pending,bookRevision:2},{action:"approve",id:"O"})).toEqual({error:"staleSource"});
    expect(run({...pending,bookRevision:2},{action:"save",id:"O",payload:order})).toMatchObject({revision:4});
    expect(supplyNeedsNote(request,["overNorm"])).toBe(true);
    expect(run(v,{action:"save",payload:{...request,code:"R2"}})).toEqual({error:"reasonRequired"});
    expect(previewSupply(v,{...request,code:"R2"})).toMatchObject({snapshot:{warnings:expect.arrayContaining(["overNorm"])}});
  });
  it("rejects duplicate, closed, orphan and invalid documents, verifies IFC conversion and allows rejection of outdated drafts",()=>{
    const v=draft(blank(),request);
    expect(previewSupply(v,order)).toEqual({error:"notFound"});
    expect(run(v,{action:"reject",id:"R",reason:" "})).toHaveProperty("error");
    const b=apply({...v,bookRevision:2},{action:"reject",id:"R",reason:"Cancelled"});
    expect(run(b,{action:"approve",id:"R"})).toEqual({error:"closed"});
    expect(previewSupply(b,{...request,code:" r "})).toEqual({error:"duplicate"});
    for(const diff of [{quantity:-1},{quantity:0},{quantity:0.0000001},{quantity:Infinity},{date:"2026-02-29"},{needBy:"2025-12-31"}]){
      expect(previewSupply(blank(),{...request,...diff})).toHaveProperty("error");
    }
    const source={versionId:"V",code:"T",revision:2,usage:2.5,quantity:4};
    expect(previewSupply(blank(),{...request,source})).toHaveProperty("snapshot");
    expect(previewSupply(blank(),{...request,source,quantity:9})).toHaveProperty("error");
  });
  it("tracks multiple locations, caps deliveries and issues, requires real quantities and freezes count movements",()=>{
    const v=stocked();
    const b=post(v,{...receipt,code:"T2",warehouse:"B"});
    expect(previewSupply(b,{...receipt,quantity:1,code:"T3"})).toEqual({error:"orderLimit"});
    expect(previewSupply(b,{...issue,quantity:4})).toEqual({error:"stockLimit"});
    expect(previewSupply(b,{...issue,warehouse:"C"})).toEqual({error:"stockLimit"});
    expect(previewSupply(b,{...issue,zone:" "})).toHaveProperty("error");
    expect(previewSupply(b,{...issue,link:{versionId:"",guid:""}})).toHaveProperty("error");
    expect(previewSupply(b,{...issue,warehouse:" a "})).toMatchObject({snapshot:{before:3,delta:-1,value:110}});
    const c=post(b,{...issue,warehouse:"a"});
    const d=post(c,{...count,quantity:0});
    expect(d.entries.at(-1)?.snapshot).toMatchObject({before:2,delta:-2,value:-220,warnings:["stockDifference"]});
    expect(supplyTotals(d)).toMatchObject({items:[{received:6,issued:1,stock:3}],stocks:[
      {warehouse:"A",received:3,issued:1,adjustment:-2,stock:0},{warehouse:"B",stock:3}],
      orders:[{received:6,remaining:0}]});
    expect(previewSupply(d,{...issue,code:"I2"})).toHaveProperty("error");
  });
  it("rechecks count drafts against actual stock after concurrent issues and accepts unchanged counts",()=>{
    const v=stocked();
    expect(run(v,{action:"save",payload:{...count,note:""}})).toEqual({error:"reasonRequired"});
    const b=post(draft(v,count),issue);
    expect(run(b,{action:"approve",id:"C"})).toEqual({error:"staleCount"});
    const c=apply(b,{action:"save",payload:{...count,note:""},id:"C"});
    expect(approve(c,"C").entries.at(-1)?.snapshot.delta).toBe(0);
    expect(previewSupply(v,{...count,warehouse:"Other"})).toHaveProperty("error");
  });
  it("warns on prepaid orders and revalidates payment limits and date at approval",()=>{
    const v=stocked();
    const second={...payment,code:"P2",amount:600};
    expect(previewSupply(v,second)).toMatchObject({snapshot:{value:600,warnings:["aheadOfReceipt"]}});
    expect(previewSupply(v,{...payment,amount:1.5})).toHaveProperty("error");
    const b=post(draft(v,second),payment);
    expect(run(b,{action:"approve",id:"P2"})).toEqual({error:"payLimit"});
    const c=post(b,{...payment,code:"P3",amount:410,date:"2026-02-01"});
    expect(supplyTotals(c)).toMatchObject({paid:660,orders:[{paid:660,due:0}],items:[{paid:660}]});
    expect(supplyDate(c)).toBe("2026-02-01");
    expect(previewSupply(c,issue)).toEqual({error:"date"});
  });
  it("keeps fractional quantities exact across split receipts and issues",()=>{
    const v=post(post(blank(),request),{...order,quantity:0.3});
    const b=post(post(v,{...receipt,quantity:0.1}),{...receipt,code:"T2",quantity:0.2});
    expect(supplyTotals(b)).toMatchObject({stocks:[{stock:0.3}],orders:[{remaining:0}]});
    const c=post(b,{...issue,quantity:0.3});
    expect(supplyTotals(c).stocks[0]?.stock).toBe(0);
  });
  it("protects frozen requests from incompatible replacement IDs while allowing new prices",()=>{
    const v=post(blank(),request);
    for(const diff of [{unit:"m"},{kind:"equipment" as const},{code:"OTHER"}]){
      const replacement={...v,bookRevision:2,book:{...data,prices:[{...price,...diff}]}};
      expect(supplyTotals(replacement)).toMatchObject({budget:null,items:[{input:price,planned:null,warnings:["unpriced"]}]});
      expect(previewSupply(replacement,{...request,code:"R2"})).toHaveProperty("error");
    }
    const changed={...v,bookRevision:2,book:{...data,prices:[{...price,unit:"M2",price:120}]}};
    expect(supplyTotals(changed)).toMatchObject({budget:1250,items:[{requested:10,planned:10,rate:125}]});
    expect(v.entries[0]?.snapshot.rate).toBe(100);
  });
  it("excludes free offers and handles decimal consumption without false over-norms",()=>{
    const free={...offer,id:"free",price:0,freight:0};
    const v={...blank(),book:{...data,prices:[price,offer,free],works:[{...data.works[0]!,quantity:3,parts:[{input:"base",usage:0.1,factor:1}]}]}};
    expect(supplyOffers(v,price)).toEqual([offer]);
    expect(supplyTotals(v).items[0]?.planned).toBe(0.3);
    const b=post(v,{...request,quantity:0.3});
    expect(previewSupply(b,{...order,quantity:0.3})).toMatchObject({snapshot:{warnings:expect.not.arrayContaining(["aboveLowest"])}});
    const c={...blank(),book:{...data,works:[{...data.works[0]!,quantity:3,parts:[{input:"base",usage:0.7,factor:1}]}]}};
    expect(previewSupply(c,{...request,quantity:2.1})).toMatchObject({snapshot:{warnings:[]}});
  });
  it("refuses a tiny order whose quantity would disappear from the remaining allowance",()=>{
    const big=post(blank(),{...request,quantity:1e12,note:"Bulk"});
    const small={...order,offerId:null,price:1e6,quantity:0.000001};
    expect(previewSupply(big,small)).toEqual({error:"limit"});
  });
  it("keeps IFC-only requests frozen while pricing new documents from the current input",()=>{
    const source={versionId:"V",revision:1,code:"T",quantity:5,usage:2};
    const v=post({...blank(),book:{...data,works:[]}},{...request,source});
    const latest={...price,price:120};
    const updated={...v,bookRevision:2,book:{...v.book,prices:[latest,offer]}};
    expect(supplyTotals(updated)).toMatchObject({budget:null,items:[{input:latest,planned:null,rate:125,requested:10}]});
    const next=post(updated,{...request,code:"R2",source});
    expect(next.entries[0]?.snapshot).toMatchObject({rate:100,value:1000,input:price,bookRevision:1});
    expect(next.entries[1]?.snapshot).toMatchObject({rate:125,value:1250,input:latest,bookRevision:2});
    expect(previewSupply(next,order)).toMatchObject({snapshot:{rate:125,warnings:["unpriced"]}});
    const changed={...updated,book:{...v.book,prices:[{...latest,unit:"kg"}]}};
    expect(previewSupply(changed,{...request,code:"R3",source})).toEqual({error:"staleSource"});
  });
});
