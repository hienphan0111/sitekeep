import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {EstimateNorm,EstimateWork} from "@sitekeep/shared";
import {Editor, Grid, Pager, type Tools} from "./Controls";
import {GroupEditor,WorkEditor} from "./Editors";
import {norm, value} from "./calculate";
import {tr} from "./labels";
import "./norms.css";
import {importableWorks,normFromWork,normPrices,workFromNorm,type Discipline} from "./norms";

type Panel={type:"import"|"group"}|{type:"edit";item?:EstimateNorm;clone?:boolean}|{type:"use";item:EstimateNorm};
const maxNorms=5000;
const useLabels=()=>useTranslation("coordination",{keyPrefix:"estimatesNorm"});

function Category({discipline,change}:{discipline:Discipline;change:(d:Discipline)=>void}){
  const {t}=useLabels();
  return <label>{t("discipline")}
    <select data-testid="norm-discipline" value={discipline} onChange={e=>change(e.target.value as Discipline)}>
      <option value="building">{t("building")}</option><option value="mep">{t("mep")}</option>
    </select>
  </label>;
}

function RecipeEditor({tools,item,clone,initial}:{tools:Tools;item?:EstimateNorm;clone?:boolean;initial:Discipline}){
  const {t}=useLabels();
  const [d,change]=useState(item?.discipline ?? initial);
  const [reference,setReference]=useState(item?.reference ?? "");
  const [classes,setClasses]=useState(item?.ifcClasses.join(", ") ?? "");
  const [seed]=useState(()=>item ? workFromNorm(item,"",clone ? undefined : item.id) : undefined);
  const rows=tools.book.norms ?? [];
  async function save(work?:EstimateWork) {
    if(!work) return tools.save({norms:rows.filter(r=>r.id!==item?.id)});
    if(!work.parts.length)throw Error(t("requireParts"));
    const tags=classes.trim().split(/[\s,;]+/).filter(Boolean);
    if(tags.length>16 || tags.some(c=>!/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(c) || /^ifc$/i.test(c)) ||
      new Set(tags.map(c=>c.toLowerCase().replace(/^ifc/,""))).size!==tags.length)throw Error(t("invalidClass"));
    const row=normFromWork(work,d,reference,tags,work.id);
    return tools.save({norms:item&&!clone ? rows.map(r=>r.id===row.id?row:r) : [...rows,row]});
  }
  const metadata=<>
    <Category discipline={d} change={change}/>
    <label>{t("reference")}<input data-testid="norm-reference" value={reference} maxLength={500} onChange={e=>setReference(e.target.value)}/></label>
    <label>{t("classes")}<input data-testid="norm-classes" placeholder={t("classExample")} value={classes} onChange={e=>setClasses(e.target.value)}/></label>
  </>;
  return <WorkEditor tools={tools} group="" item={clone?undefined:seed} seed={seed}
    recipe={{metadata,save,title:t(clone?"clone":item?"edit":"create"),action:t("save"),remove:t("remove")}}/>;
}

function ImportWorks({tools:{book,report,close,save},initial}:{tools:Tools;initial:Discipline}){
  const {t}=useLabels();
  const [d,change]=useState(initial);
  const [group,setGroup]=useState(()=>book.works.find(w=>w.parts.length)?.group ?? book.groups[0]?.id ?? "");
  const [query,search]=useState("");
  const [page,setPage]=useState(0);
  const [selected,select]=useState(new Set<string>());
  const rows=useMemo(()=>importableWorks(book,d,group),[book,d,group]);
  const filtered=useMemo(()=>rows.filter(w=>norm(w.code+" "+w.name).includes(norm(query))),[rows,query]);
  const prices=useMemo(()=>new Map(report.works.map(w=>[w.work.id,w.unitPrice])),[report]);
  const current=book.norms ?? [];
  const overflow=selected.size+current.length>maxNorms;
  function reset(){select(new Set());setPage(0);search("");}
  function check(ids:string[],on:boolean){
    const next=new Set(selected);
    ids.forEach(id=>on?next.add(id):next.delete(id));
    select(next);
  }
  function commit(){
    const source=book.groups.find(g=>g.id===group)!.name;
    const added=rows.filter(w=>selected.has(w.id)).map(w=>{
      const ref=[tr("estimate")+" #"+book.revision,source,w.row && tr("row")+" "+w.row].filter(Boolean).join(" · ");
      return normFromWork(w,d,ref,[]);
    });
    return save({norms:[...current,...added]});
  }
  return <Editor wide title={t("import")} close={close} action={t("add",{n:selected.size})} disabled={!selected.size||overflow} onSave={commit}>
    <p className="ce-tip">{t("importHelp")}</p>
    <div className="ce-grid">
      <Category discipline={d} change={v=>{change(v);reset();}}/>
      <label>{tr("section")}<select data-testid="norm-group" value={group} onChange={e=>{setGroup(e.target.value);reset();}}>
        {book.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      <label>{tr("searchCode")}<input type="search" value={query} onChange={e=>{search(e.target.value);setPage(0);}}/></label>
    </div>
    {overflow&&<p className="ce-warning" role="alert">{t("limit")}</p>}
    {filtered.length ? <>
      <label className="ce-check"><input type="checkbox" data-testid="norm-all" checked={filtered.every(w=>selected.has(w.id))}
        onChange={e=>check(filtered.map(w=>w.id),e.target.checked)}/>{t("select",{n:filtered.length})}</label>
      <Grid label={t("import")} headers={["",tr("row"),tr("code"),tr("workName"),tr("unitShort"),tr("consumption"),tr("unitPriceVnd")]}>
        {filtered.slice(page*30,page*30+30).map(w=><tr key={w.id}>
          <td><input type="checkbox" aria-label={w.code+" · "+w.name} checked={selected.has(w.id)}
            onChange={e=>check([w.id],e.target.checked)}/></td>
          <td>{w.row || "—"}</td><td>{w.code}</td><td className="ce-text">{w.name}</td>
          <td>{w.unit}</td><td>{w.parts.length}</td><td className="ce-number">{value(prices.get(w.id))}</td>
        </tr>)}
      </Grid>
      <Pager total={filtered.length} page={page} set={setPage}/>
    </> : <p className="muted">{tr("noMatches")}</p>}
  </Editor>;
}

export function NormLibrary({tools}:{tools:Tools}){
  const {t}=useLabels();
  const {book}=tools;
  const [panel,open]=useState<Panel>();
  const [discipline,change]=useState<Discipline|"">("");
  const [query,search]=useState("");
  const [page,setPage]=useState(0);
  const local={...tools,close:()=>open(undefined)};
  const rows=book.norms ?? [];
  const rates=useMemo(()=>normPrices(book),[book]);
  const filtered=useMemo(()=>rows.filter(n=>(!discipline||n.discipline===discipline) &&
    norm([n.code,n.name,n.reference,...n.ifcClasses].join(" ")).includes(norm(query))),[rows,discipline,query]);
  const current=Math.min(page,Math.max(0,Math.ceil(filtered.length/30)-1));
  const full=rows.length>=maxNorms;
  return <section className="card ce-panel norm-library">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("title")} · {rows.length}</h2>
      <button type="button" disabled={full||!book.works.some(w=>w.parts.length)} data-testid="norm-import" onClick={()=>open({type:"import"})}>{t("import")}</button>
      <button type="button" disabled={full} data-testid="norm-new" onClick={()=>open({type:"edit"})}>{t("create")}</button>
    </div>
    <p className="muted">{t("help")}</p>
    {full&&<p className="ce-warning">{t("limit")}</p>}
    {!rows.length ? <p className="ce-tip">{t("empty")}</p> : <>
      {!book.groups.length&&<button type="button" onClick={()=>open({type:"group"})}>{tr("addSection")}</button>}
      <div className="row wrap ce-tools">
        <select aria-label={t("discipline")} value={discipline} onChange={e=>{change(e.target.value as Discipline|"");setPage(0);}}>
          <option value="">{tr("allCategories")}</option><option value="building">{t("building")}</option><option value="mep">{t("mep")}</option>
        </select>
        <input type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={e=>{search(e.target.value);setPage(0);}}/>
        <b>{filtered.length} / {rows.length}</b>
      </div>
      {filtered.length ? <Grid label={t("title")} headers={[tr("code"),tr("workName"),tr("unitShort"),tr("consumption"),tr("unitPriceVnd"),tr("actions")]}>
        {filtered.slice(current*30,current*30+30).map(n=><tr key={n.id}>
          <td><b>{n.code}</b><small>{t(n.discipline)}</small></td>
          <td className="ce-text">{n.name}<small className="muted">{n.reference}</small><small>{n.ifcClasses.join(" · ")}</small></td>
          <td data-label={tr("unitShort")}>{n.unit}</td><td data-label={tr("consumption")}>{n.parts.length}</td>
          <td className="ce-number" data-label={tr("unitPriceVnd")}>{rates.get(n.id)===null ? <span className="ce-warn">{tr("noPrice")}</span> : value(rates.get(n.id))}</td>
          <td><div className="row wrap">
            <button type="button" className="small" data-testid="norm-edit" onClick={()=>open({type:"edit",item:n})}>{tr("details")}</button>
            <button type="button" className="small" disabled={full} data-testid="norm-clone" onClick={()=>open({type:"edit",item:n,clone:true})}>{t("clone")}</button>
            <button type="button" className="small" disabled={!book.groups.length||book.works.length>=5000} data-testid="norm-use"
              onClick={()=>open({type:"use",item:n})}>{tr("addWork")}</button>
          </div></td>
        </tr>)}
      </Grid> : <p>{tr("noMatches")}</p>}
      <Pager page={current} set={setPage} total={filtered.length}/>
    </>}
    {panel?.type==="group"&&<GroupEditor tools={local}/>}
    {panel?.type==="import"&&<ImportWorks tools={local} initial={discipline||"building"}/>}
    {panel?.type==="edit"&&<RecipeEditor tools={local} initial={discipline||"building"} item={panel.item} clone={panel.clone}/>}
    {panel?.type==="use"&&<WorkEditor tools={local} group="" seed={workFromNorm(panel.item,book.groups[0]!.id)}/>}
  </section>;
}
