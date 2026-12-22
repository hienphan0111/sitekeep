import type {BoqElement, EstimateBook} from "@sitekeep/shared";
import {parseDong, type Book} from "../coordination/boq-editor";
import {estimateOptions, planRate, unitScale, type PlannedRate} from "./ifc-rate";
import {normPrices, type Discipline} from "./norms";

type Candidate=ReturnType<typeof estimateOptions>[number] & {ifcClasses?:string[]};
type Evidence="ifcClass"|"name"|"material"|"type";
export type Suggestion={item:Candidate; guid:string; reasons:Evidence[]; quantity:number; score:number};

export function normOptions(book:EstimateBook,label:(d:Discipline)=>string):Candidate[]{
  const rates=normPrices(book);
  return (book.norms ?? []).map(n=>{
    const title=label(n.discipline);
    const source=[title+" #"+book.revision,n.code,n.unit,n.reference].filter(Boolean).join(" · ");
    return {id:"norm:"+n.id,code:n.code,name:n.name,unit:n.unit,price:rates.get(n.id) ?? null,
      label:[title,n.code,n.name,n.unit,n.reference].filter(Boolean).join(" · "),
      ifcClasses:n.ifcClasses,source:source.slice(0,200).replace(/[\uD800-\uDBFF]$/,"")};
  });
}

// A class hint contributes to ranking only. Dimensions still require a measured quantity on the element.
const aliases:Record<string,string[]>={
  wall:["tường","wall","duvar"],slab:["sàn","slab","doseme"],column:["cột","column","kolon"],
  beam:["dầm","beam","kiris"],footing:["móng","footing","temel"],pile:["cọc","pile","kazik"],
  roof:["mái","roof","cati"],door:["cửa đi","door","kapi"],window:["cửa sổ","window","pencere"],
  stair:["cầu thang","stair","merdiven"],railing:["lan can","railing","korkuluk"],
  pipesegment:["ống nước","ống cấp","ống thoát","ống nhựa","ống thép","ống ppr","ống pvc","ống hdpe","pipe","boru"],
  pipefitting:["phụ kiện ống","cút","pipe fitting","boru baglanti"],
  ductsegment:["ống gió","duct","hava kanali"],ductfitting:["phụ kiện ống gió","duct fitting"],
  pump:["bơm","pump","pompa"],valve:["van","valve","vana"],fan:["quạt","fan"],
  cablesegment:["dây điện","dây cáp","cáp điện","cable","kablo"],
  cablecarriersegment:["máng cáp","thang cáp","cable tray","kablo tavasi"],
  lightfixture:["đèn","luminaire","light fixture","armatur"],outlet:["ổ cắm","socket","priz"],
  airterminal:["miệng gió","cửa gió","air terminal","menfez"],boiler:["nồi hơi","boiler","kazan"],
  electricdistributionboard:["tủ điện","distribution board","elektrik panosu"],
};
function fold(raw:string|null) {
  return (raw ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d").replace(/ı/g,"i")
    .replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
const classKey=(s:string)=>s.toLowerCase().replace(/^ifc/,"").replace(/(standard|elemented)case$/,"");
const weak=new Set(["basic","generic","family","type","standard","loai","cong","tac","lap","dat","thi","xay","the","and","ong"]);
const clues=(s:string|null)=>new Set(fold(s).split(" ").filter(w=>w.length>=3 && /\p{L}/u.test(w) && !weak.has(w)));
const hits=(text:string,set:Set<string>)=>[...set].filter(word=>text.includes(" "+word+" ")).length;

export function availableElement(e:BoqElement) {
  return e.issue!=="duplicate" && /^[0-3][0-9A-Za-z_$]{21}$/.test(e.guid) && !/^0+$/.test(e.guid);
}
function measured(e:BoqElement,item:Candidate) {
  const basis=unitScale(item.unit);
  if(!basis || item.price===null) return;
  const n=basis.unit==="count" ? 1 : e[basis.unit];
  return n!==null && n>0 && Number.isFinite(n) ? n : undefined;
}

export function suggestRates(e:BoqElement,rows:Candidate[]):Suggestion[] {
  if(!availableElement(e))return [];
  const key=classKey(e.ifcClass);
  const hints=(aliases[key] ?? []).map(s=>" "+fold(s)+" ");
  const name=clues(e.name), type=clues(e.type), material=clues(e.material);
  const result:Suggestion[]=[];
  for(const item of rows) {
    if(item.id.startsWith("price:"))continue;
    const quantity=measured(e,item);
    if(quantity===undefined)continue;
    const tagged=!!item.ifcClasses?.length;
    if(tagged && !item.ifcClasses!.some(s=>classKey(s)===key))continue;
    const text=" "+fold(item.name+" "+item.code)+" ";
    const byClass=tagged || hints.some(h=>text.includes(h)) || text.includes(" ifc"+key+" ");
    const names=hits(text,name), types=hits(text,type), materials=hits(text,material);
    // Avoid suggesting unrelated work solely on the basis of a shared material or a single generic word.
    if(!byClass && names+types<2 && ![e.type,e.name].some(s=>s && fold(s).length>=3 && text.includes(" "+fold(s)+" ")))continue;
    const reasons:Evidence[]=[];
    if(byClass)reasons.push("ifcClass");
    if(types)reasons.push("type");
    if(materials)reasons.push("material");
    if(names)reasons.push("name");
    const score=(tagged ? 50 : byClass ? 15 : 0)+Math.min(types,3)*4+Math.min(materials,3)*3+Math.min(names,3)*2;
    result.push({item,guid:e.guid,reasons,quantity,score});
  }
  return result.sort((a,b)=>b.score-a.score || a.item.code.localeCompare(b.item.code));
}

// A selected suggestion can add a GUID exception. It must never reprice every other element using that code.
export function planAssignment(book:Book,e:BoqElement,choice:Suggestion,code:string) {
  if(!availableElement(e) || choice.guid!==e.guid || measured(e,choice.item)!==choice.quantity)
    return {error:"staleElement"} as const;
  if(book.overrides.has(e.guid))return {error:"assigned"} as const;
  if(book.overrides.size>=2000)return {error:"mappingLimit"} as const;
  const plan=planRate(book,choice.item,code);
  if("error" in plan)return plan;
  const old=plan.previous;
  if(old && (parseDong(old.price,1e12)!==Number(plan.rate.price) || old.source!==plan.rate.source))
    return {error:"rateConflict"} as const;
  const overrides=new Map(book.overrides).set(e.guid,plan.rate.id);
  return {...plan,draft:{...(old ? book : plan.draft),overrides}} satisfies PlannedRate;
}
