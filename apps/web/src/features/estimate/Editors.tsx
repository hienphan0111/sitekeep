import {MachineEditor} from "./MachineEditor";
import {tr,costLabel} from "./labels";
import {useMemo,useState,type ReactNode} from "react";
import type {CostKind,EstimateGroup,EstimateWork,InputPrice} from "@sitekeep/shared";
import {Category,Editor,Grid,Num,origins,type Tools} from "./Controls";
import {calculateEstimate,kinds,money,norm,priceName,sameUnit,typeNames,uuid,value,zero} from "./calculate";

export function AccessEditor({tools:{book,save,close}}:{tools:Tools}){
  const [ids,change]=useState(book.editors.filter(id=>book.members.some(m=>m.id===id)));
  const [q,find]=useState("");
  return <Editor close={close} title={tr("estimators")} onSave={()=>save({editors:ids})}>
    <p>{tr("accessHint")}</p>
    <input type="search" placeholder={tr("findMember")} aria-label={tr("findMember")} value={q} onChange={e=>find(e.target.value)}/>
    {book.members.filter(m=>norm(m.name+" "+(m.company??"")).includes(norm(q))).map(m=>
      <label className="ce-check" key={m.id}><input type="checkbox" value={m.id} name="editor" checked={ids.includes(m.id)}
        onChange={e=>change(e.target.checked?[...ids,m.id]:ids.filter(i=>i!==m.id))}/><span>{m.name} · {m.company??"—"}</span></label>)}
  </Editor>;
}

export function PriceEditor({tools:{book,save,quotes,close},item,kind}:{tools:Tools;item?:InputPrice;kind?:CostKind}){
  const [p,update]=useState<InputPrice>(()=>item??{id:uuid(),code:"",kind:kind??"material",name:"",source:"manual",
    price:null,freight:0,unit:"",note:"",row:0,sheet:"",supplier:"",date:"",versionId:null});
  const patch=(d:Partial<InputPrice>)=>update({...p,...d});
  const count=book.works.filter(w=>w.parts.some(r=>r.input===p.id)).length;
  const links=(book.norms??[]).filter(n=>n.parts.some(r=>r.input===p.id)).length;
  const [remove,drop]=useState(false);
  async function submit(){
    if(!remove&&p.machine&&p.price===null)throw new Error(costLabel("shiftInvalid"));
    if(item&&(count||links) && (!sameUnit(p.unit,item.unit) || p.kind!==item.kind))throw new Error(tr("rateInUse"));
    if(p.source==="quote"&&!p.versionId)throw new Error(tr("selectOriginal"));
    await save({prices:!item?[...book.prices,p]:remove?book.prices.filter(r=>r.id!==p.id):book.prices.map(r=>r.id===p.id?p:r)});
  }
  return <Editor title={item?tr("priceDetails"):tr("addInput")} close={close} onSave={submit} action={remove?tr("confirmDelete"):tr("savePrice")}>
    {links>0&&<div className="ce-warning">{costLabel("normLinks")} · {links}</div>}
    {count>0 && <div className="ce-warning">{tr("recalculatePrefix")} {count} {tr("recalculateSuffix")}</div>}
    <div className="ce-grid">
      <label>{tr("category")}<Category value={p.kind} set={kind=>patch({kind,machine:undefined})}/></label>
      <label>{tr("code")}<input name="code" maxLength={100} value={p.code} onChange={e=>patch({code:e.target.value})}/></label>
      <label>{tr("unit")}<input name="unit" required readOnly={!!p.machine} value={p.unit} maxLength={50} onChange={e=>patch({unit:e.target.value})}/></label>
    </div>
    <label>{tr("specification")}<input required maxLength={600} name="name" value={p.name} onChange={e=>patch({name:e.target.value})}/></label>
    <div className="ce-grid">
      <label>{tr("unitPriceVnd")}{p.machine?<input readOnly value={money(p.price)}/>:<Num label={tr("unitPrice")} value={p.price} set={price=>patch({price})} optional/>}</label>
      <label>{tr("freightVnd")}<Num label={tr("freight")} value={p.freight} set={n=>patch({freight:n??0})}/></label>
      <label>{tr("effectiveDate")}<input type="date" value={p.date} onChange={e=>patch({date:e.target.value})}/></label>
      <label>{tr("source")}<select name="origin" value={p.source} onChange={e=>patch({source:e.target.value as InputPrice["source"]})}>
        {Object.entries(origins()).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      <label>{tr("priceBasis")}<input maxLength={250} value={p.supplier} onChange={e=>patch({supplier:e.target.value})}/></label>
      <label>{tr("originalFile")}<select value={p.versionId??""} onChange={e=>patch({versionId:e.target.value||null,sheet:"",row:0})}>
        <option value="">{tr("unlinked")}</option>{quotes.map(q=><option key={q.versionId} value={q.versionId}>{q.fileName} · V{q.version}</option>)}
      </select></label>
    </div>
    {p.kind==="machine"&&<MachineEditor price={p} patch={patch}/>}
    <label>{tr("originNote")}<textarea rows={2} value={p.note} maxLength={1500} onChange={e=>patch({note:e.target.value})}/></label>
    <div className="ce-tip">{tr("sitePricePrefix")} {p.price===null?tr("noPrice"):value(p.price+p.freight)+" đ/"+p.unit}</div>
    {item&&!count&&!links&&<label className="ce-check"><input type="checkbox" checked={remove} onChange={e=>drop(e.target.checked)}/><span>{tr("deleteUnusedPrice")}</span></label>}
  </Editor>;
}

export function GroupEditor({tools:{close,book,save},item}:{tools:Tools;item?:EstimateGroup}){
  const [g,set]=useState<EstimateGroup>(()=>item??{id:uuid(),name:"",overhead:0,profit:0,other:0,temporary:0,vat:0,reference:null,versionId:null});
  const labels={overhead:tr("overhead"),other:tr("unmeasuredWork"),profit:tr("profit"),vat:tr("vat"),temporary:tr("temporaryFacilities")};
  return <Editor close={close} title={item?tr("sectionFactors"):tr("createSection")} onSave={()=>save({groups:item?book.groups.map(x=>x.id===g.id?g:x):[...book.groups,g]})}>
    <label>{tr("sectionName")}<input name="name" value={g.name} maxLength={300} required onChange={e=>set({...g,name:e.target.value})}/></label>
    <div className="ce-grid">{(Object.keys(labels) as (keyof typeof labels)[]).map(k=>
      <label key={k}>{labels[k]} (%)<Num label={labels[k]} value={g[k]} max={1000} set={n=>set({...g,[k]:n??0})}/></label>)}</div>
    <p className="muted">{tr("factorHint")}</p>
  </Editor>;
}

type WorkForm={
  tools:Tools;
  group:string;
  item?:EstimateWork;
  seed?:EstimateWork;
  recipe?:{metadata:ReactNode;title:string;action:string;remove:string;save:(work?:EstimateWork)=>Promise<void>};
};
export function WorkEditor({tools:{close,book,save,report},item,group,seed,recipe}:WorkForm){
  const [w,set]=useState<EstimateWork>(()=>item??seed??{id:uuid(),name:"",code:"",unit:"",quantity:null,row:0,parts:[],extra:zero(),group:group||book.groups[0]?.id||""});
  const [q,find]=useState(""),[remove,drop]=useState(false);
  const list=useMemo(()=>book.prices.filter(p=>norm(priceName(p)).includes(norm(q))).slice(0,100),[q,book]);
  const calc=calculateEstimate({...book,works:[w]}).works[0]!;
  const patch=(d:Partial<EstimateWork>)=>set({...w,...d});
  function part(i:number,key:"usage"|"factor",n:number|null){
    patch({parts:w.parts.map((r,j)=>i===j?{...r,[key]:n??0}:r)});
  }
  function add(id:string){
    if(id)patch({parts:[...w.parts,{input:id,usage:1,factor:1}]});
  }
  return <Editor title={recipe?.title ?? (item?tr("unitRates"):tr("createWork"))} close={close} wide action={remove?tr("confirmDelete"):recipe?.action ?? tr("saveWork")}
    onSave={()=>recipe?recipe.save(remove?undefined:w):save({works:!item?[...book.works,w]:remove?book.works.filter(a=>a.id!==w.id):book.works.map(a=>a.id===w.id?w:a)})}>
    <div className="ce-grid">
      {recipe?recipe.metadata:<label>{tr("section")}<select value={w.group} onChange={e=>patch({group:e.target.value})}>{book.groups.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select></label>}
      <label>{tr("workCode")}<input required name="code" maxLength={100} value={w.code} onChange={e=>patch({code:e.target.value})}/></label>
      <label>{tr("unit")}<input required name="unit" maxLength={50} value={w.unit} onChange={e=>patch({unit:e.target.value})}/></label>
      <label>{tr("workName")}<input required name="name" maxLength={1000} value={w.name} onChange={e=>patch({name:e.target.value})}/></label>
      {!recipe&&<label>{tr("quantity")}<Num label={tr("quantity")} value={w.quantity} optional set={quantity=>patch({quantity})}/></label>}
    </div>
    <div className="row wrap ce-tools">
      <input type="search" aria-label={tr("searchPrices")} placeholder={tr("filterSupplier")} value={q} onChange={e=>find(e.target.value)}/>
      <select aria-label={tr("addResource")} value="" onChange={e=>add(e.target.value)}>
        <option value="">{tr("pickResource")}{list.length})</option>
        {list.map(p=><option key={p.id} value={p.id}>{priceName(p)} · {value(p.price)}</option>)}
      </select>
    </div>
    {w.parts.length>0 && <Grid label={tr("usageBreakdown")} headers={[tr("input"),tr("unitShort"),tr("norm"),tr("factor"),tr("sitePrice"),tr("amount"),""]}>
      {w.parts.map((r,i)=>{
        const p=report.prices.get(r.input)!;
        const rate=p.price===null?null:p.price+p.freight;
        return <tr key={i}><td className="ce-text"><b>{typeNames[p.kind]} · {p.code}</b><br/>{p.name}
          <div className="small muted">{p.supplier} {p.sheet} {p.row||""}</div>
          <select aria-label={tr("replaceSource")} value={p.id} onChange={e=>patch({parts:w.parts.map((row,j)=>i===j?{...row,input:e.target.value}:row)})}>
            {book.prices.filter(a=>p.kind===a.kind&&sameUnit(p.unit,a.unit)).map(a=><option key={a.id} value={a.id}>{priceName(a)} · {value(a.price)} · {a.row||""}</option>)}
          </select></td>
          <td>{p.unit}</td><td><Num label={tr("norm")} value={r.usage} set={n=>part(i,"usage",n)}/></td>
          <td><Num label={tr("factor")} value={r.factor} set={n=>part(i,"factor",n)}/></td>
          <td>{value(rate)}</td><td>{value(rate===null?null:r.usage*r.factor*rate)}</td>
          <td><button type="button" className="small" onClick={()=>patch({parts:w.parts.filter((_,j)=>i!==j)})}>{tr("remove")}</button></td></tr>;
      })}
    </Grid>}
    <div className="ce-grid">{kinds.map(k=><label key={k}>{typeNames[k]} {tr("otherPercent")}
      <Num label={typeNames[k]} value={w.extra[k]} max={1000} set={n=>patch({extra:{...w.extra,[k]:n??0}})}/></label>)}</div>
    <div className="ce-tip">{tr("unitPricePrefix")} {value(calc.unitPrice)} đ/{w.unit}{!recipe&&<>　 {tr("amountPrefix")} {money(calc.amount)} đ</>}</div>
    {item && <label className="ce-check"><input type="checkbox" checked={remove} onChange={e=>drop(e.target.checked)}/><span>{recipe?.remove ?? tr("deleteWork")}</span></label>}
  </Editor>;
}
