import type { BoqConfig, BoqSettings, BoqUnit, BoqRate, BoqRule } from "@sitekeep/shared";

/** Empty means unknown. A malformed amount must block saving rather than become zero. */
export function parseDong(raw: string, max: number): number | null | undefined {
  const value=raw.trim();
  if (!value) return null;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) return undefined;
  const n=Number(value.replace(/\./g,""));
  return Number.isSafeInteger(n) && n<=max ? n : undefined;
}

export function unitOf(raw: string): BoqUnit | undefined {
  switch (raw.trim().toLowerCase()) {
    case "count": case "cái": case "cai": case "adet": case "pcs": case "ea": return "count";
    case "length": case "m": return "length";
    case "area": case "m2": case "m²": return "area";
    case "volume": case "m3": case "m³": return "volume";
  }
}

type EditedRate=Omit<BoqRate,"price"> & {id:number; price:string};
type EditedRule=Omit<BoqRule,"code"> & {rateId:number};
export interface Book {
  revision:number;
  rates:EditedRate[];
  rules:EditedRule[];
  overrides:Map<string,number>;
  budget:string;
  readers:string[];
}
export type EditTab="rates"|"rules"|"manual"|"access";
export type BookError={
  error:"invalidCode"|"duplicateCode"|"invalidPrice"|"invalidName"|"invalidUnit"|"invalidColumns"|"invalidRule"|
    "duplicateRule"|"limit"|"invalidBudget"|"inUse"|"unapplied";
  tab:EditTab;
  row?:number;
};

// Keep draft mappings stable while the administrator edits or renames a work code.
export function editBook(book:BoqConfig|BoqSettings):Book {
  const active="members" in book ? new Set(book.members.map(m=>m.id)) : null;
  const ids=new Map(book.rates.map(({code},i)=>[code,i]));
  return {
    revision:book.revision,budget:book.budget?.toString() ?? "",
    readers:active ? book.readers.filter(id=>active.has(id)) : book.readers,
    rates:book.rates.map((r,id)=>({...r,id,price:r.price?.toString() ?? ""})),
    rules:book.rules.map(({code,...r})=>({...r,rateId:ids.get(code) ?? -1})),
    overrides:new Map(book.overrides.map(({guid,code})=>[guid,ids.get(code) ?? -1])),
  };
}
const classKey=(name:string)=>name.trim().replace(/^IFC/i,"").toUpperCase();
const ruleKey=(r:EditedRule)=>JSON.stringify([classKey(r.ifcClass),r.type.trim().toLowerCase(),r.material.trim().toLowerCase()]).normalize("NFC");
const validClass=(r:EditedRule)=>/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(r.ifcClass.trim()) &&
  classKey(r.ifcClass)!=="" && r.type.trim().length<=160 && r.material.trim().length<=160;

export function saveBook(book:Book):BoqConfig | BookError {
  const {revision,readers}=book;
  const budget=parseDong(book.budget,1e15);
  if (budget===undefined) return {tab:"access",error:"invalidBudget"};
  if (readers.length>200) return {tab:"access",error:"limit"};
  if (book.overrides.size>2000) return {tab:"manual",error:"limit"};
  if (book.rules.length>2000) return {tab:"rules",error:"limit"};
  if (book.rates.length>1000) return {tab:"rates",error:"limit"};
  const rates:BoqRate[]=[],rules:BoqRule[]=[],overrides:BoqConfig["overrides"]=[];
  const codes=new Set<string>(),ids=new Map<number,string>(),keys=new Set<string>();
  for (const r of book.rates) {
    const code=r.code.trim().toUpperCase(),name=r.name.trim(),source=r.source.trim();
    const price=parseDong(r.price,1e12);
    const row=rates.length+1;
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(r.code.trim())) return {tab:"rates",row,error:"invalidCode"};
    if (codes.has(code)) return {tab:"rates",row,error:"duplicateCode"};
    if (!name || name.length>160 || source.length>200) return {tab:"rates",row,error:"invalidName"};
    if (price===undefined) return {tab:"rates",row,error:"invalidPrice"};
    codes.add(code);
    ids.set(r.id,code);
    rates.push({code,name,source,price,unit:r.unit});
  }
  for (const r of book.rules) {
    const row=rules.length+1,code=ids.get(r.rateId);
    if (!code || !validClass(r)) return {tab:"rules",row,error:"invalidRule"};
    if (keys.has(ruleKey(r))) return {tab:"rules",row,error:"duplicateRule"};
    keys.add(ruleKey(r));
    rules.push({ifcClass:r.ifcClass.trim(),type:r.type.trim(),material:r.material.trim(),code});
  }
  for (const [guid,id] of book.overrides) {
    const code=ids.get(id);
    if (!code) return {tab:"manual",error:"inUse"};
    overrides.push({guid,code});
  }
  return {revision,budget,readers,rates,rules,overrides};
}

type AppendResult={draft:Book;n:number}|BookError;
export const nextId=(book:Book)=>(book.rates.at(-1)?.id ?? -1)+1;

export function importRows(book:Book,raw:string):AppendResult {
  const draft={...book,rates:[...book.rates],rules:[...book.rules]};
  const rateRows:number[]=[],ruleRows:number[]=[];
  const lines=raw.split(/\r\n?|\n/);
  for (let i=0;i<lines.length;i++) {
    const line=lines[i]!;
    if (!line.trim()) continue;
    const cells=line.split("\t").map(v=>v.trim());
    const row=i+1;
    if (cells.length<4 || cells.length>8) return {tab:"rates",row,error:"invalidColumns"};
    const [code="",name="",symbol="",price="",source="",ifcClass="",type="",material=""]=cells;
    const unit=unitOf(symbol);
    if (!unit) return {tab:"rates",row,error:"invalidUnit"};
    const id=nextId(draft);
    draft.rates.push({id,code,name,unit,price,source});
    rateRows.push(row);
    if (ifcClass || type || material) {
      draft.rules.push({ifcClass,type,material,rateId:id});
      ruleRows.push(row);
    }
    if (draft.rates.length>1000 || draft.rules.length>2000) return {tab:"rates",row,error:"limit"};
  }
  const check=saveBook(draft);
  if ("error" in check) {
    const fromRule=check.tab==="rules";
    const row=check.row && (fromRule ? ruleRows[check.row-book.rules.length-1] : rateRows[check.row-book.rates.length-1]);
    return row ? {...check,tab:"rates",row} : check;
  }
  return {draft,n:rateRows.length};
}

export function suggestRows(book:Book,classes:readonly string[]):AppendResult {
  const mapped=new Set(book.rules.map(r=>classKey(r.ifcClass)));
  const codes=new Set(book.rates.map(r=>r.code.trim().toUpperCase()));
  const draft={...book,rates:[...book.rates],rules:[...book.rules]};
  for (const ifcClass of classes) {
    const key=classKey(ifcClass);
    if (mapped.has(key) || !/^[A-Z][A-Z0-9_]{0,99}$/i.test(ifcClass) || !/^[A-Z0-9]/.test(key)) continue;
    let code=key.slice(0,40);
    for(let i=2;codes.has(code);i++) code=key.slice(0,35)+"-"+i;
    const id=nextId(draft);
    draft.rates.push({id,code,name:ifcClass,unit:"count",source:"",price:""});
    draft.rules.push({rateId:id,ifcClass,type:"",material:""});
    mapped.add(key); codes.add(code);
    if (draft.rates.length>1000 || draft.rules.length>2000) return {tab:"rates",error:"limit"};
  }
  return {draft,n:draft.rates.length-book.rates.length};
}
