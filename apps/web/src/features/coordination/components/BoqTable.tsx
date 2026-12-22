import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BoqReport, BoqSide } from "@sitekeep/shared";
import { Report } from "../../nni/ReportActions";
import type { ReportSection, Table } from "../../nni/report";
import { budgetPosition, unitLabel, type ComparedLine } from "../boq-report";

type Props={report:BoqReport;lines:ComparedLine[]};
type Cell=number|string;
const cell=(x:Cell|null)=>x ?? "—";

function useColumns(r:BoqReport,lines:ComparedLine[]) {
  const {t,i18n}=useTranslation("coordination");
  return useMemo(()=>{
    const nf=new Intl.NumberFormat(i18n.language,{maximumFractionDigits:6});
    const show=(v:Cell)=>typeof v==="number" ? nf.format(v) : v;
    const from=r.from ? " V"+r.from.version : "";
    const to=" V"+r.to.version;
    const headers=[t("boqEdit.code"),t("boqEdit.name"),t("boqEdit.unit"),t("boqEdit.price"),
      ...(from ? [t("boq.quantity")+from,t("boq.amount")+from] : []),
      t("boq.quantity")+to,t("boq.amount")+to,...(from ? [t("impact.delta")] : []),t("boqEdit.source")];
    const units=new Map(lines.map(l=>[l.code,unitLabel(l.unit,t("boqEdit.count"))]));
    const rows=lines.map(l=>[l.code,l.name,units.get(l.code)!,cell(l.price),
      ...(from ? [cell(l.beforeQuantity),cell(l.before)] : []),
      cell(l.afterQuantity),cell(l.after),...(from ? [cell(l.delta)] : []),l.source]);
    const rawHeaders=["GlobalId",t("boq.elements"),t("boqEdit.ifcClass"),t("impact.floor"),t("boqEdit.code"),
      t("boq.quantity"),t("boqEdit.unit"),t("boq.reason"),t("impact.volume"),t("impact.area"),t("impact.length"),
      t("boq.source"),t("boq.mapping"),t("boqEdit.type"),t("boqEdit.material")];
    const raw=(e:BoqSide["elements"][number])=>[e.guid,cell(e.name),e.ifcClass,cell(e.storey),cell(e.code),
      cell(e.quantity),e.code ? units.get(e.code) ?? "—" : "—",t(`boq.${e.issue ?? "ok"}`),cell(e.volume),cell(e.area),cell(e.length),
      e.lengthFrom ? t(`boq.${e.lengthFrom}`) : "—",e.code ? t(e.manual ? "boqEdit.manual" : "boqEdit.automatic") : "—",
      cell(e.type),cell(e.material)];
    return {headers,rows,rawHeaders,raw,show};
  },[r,lines,t,i18n.language]);
}

export function BoqExport({report:r,lines,versions}:Props & {versions:string}) {
  const {t}=useTranslation("coordination");
  const {headers,rows,rawHeaders,raw,show}=useColumns(r,lines);
  function sections() {
    function format(title:string,headers:string[],rows:Table,widths?:number[]):ReportSection {
      return {title,headers,rows,widths,printRows:rows.map(row=>row.map(show))};
    }
    const summary:Table=[];
    function side(s:BoqSide) {
      return [s.pricedCount+"/"+s.elements.length,cell(s.subtotal),cell(s.total)];
    }
    if (r.before && r.from) summary.push(["V"+r.from.version,...side(r.before)]);
    summary.push(["V"+r.to.version,...side(r.after)]);
    if (r.before) summary.push([t("impact.delta"),"","",cell(r.delta)]);
    if (r.change) summary.push([t("boq.estimate"),"","",cell(r.change.costVnd)]);
    else if (r.budget!==null) {
      summary.push([t("boq.budget"),"","",r.budget]);
      const pos=budgetPosition(r.budget,r.after.total);
      if (pos) summary.push([t(pos.remaining<0 ? "boq.over" : "boq.remaining"),"","",Math.abs(pos.remaining)]);
    }
    const detail=(s:BoqSide,version:number)=>format(t("boq.elements")+" · V"+version,rawHeaders,s.elements.map(raw),
      [16,8,7,5,6,6,5,7,5,5,6,8,6,5,5]);
    return [format(t("boq.summary"),[t("impact.metric"),t("boq.coverage"),t("boq.subtotal"),t("boq.amount")+" (VND)"],summary),
      detail(r.after,r.to.version),...(r.before && r.from ? [detail(r.before,r.from.version)] : [])];
  }
  const scope=r.change ? "DCR-"+r.change.number+" · "+r.change.title+" · "+t("boq.within") : t("boq.scope");
  const warning=r.after.incomplete || r.before?.incomplete ? t("boq.gap") :
    r.after.total===null || r.before?.total===null ? t("boq.missing") : "";
  const info=[r.to.fileName+" · "+versions+" · "+scope+" · "+t("boq.revision")+" #"+r.revision+" · VND",
    warning,t("boq.hint")+" "+t("boq.math")].filter(Boolean).join("\n");
  return <Report wide compact paperClassName="boq-paper" title={"BIM 5D · "+t("boq.boq")} info={info} headers={headers} rows={rows}
    widths={r.before ? [9,17,6,10,8,11,8,11,10,10] : [11,22,8,14,12,15,18]}
    printRows={rows.map(row=>row.map(show))} sections={sections}/>;
}

export function BoqTable({report:r,lines}:Props) {
  const {t}=useTranslation("coordination");
  const {headers,rows,rawHeaders,raw,show}=useColumns(r,lines);
  const [details,setDetails]=useState(!lines.length);
  const [old,setOld]=useState(false);
  const [code,setCode]=useState("");
  const [issue,setIssue]=useState(false);
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(100);
  const side=old && r.before ? r.before : r.after;
  const filtered=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return side.elements.filter(e=>(!issue || !!e.issue) && (!code || e.code===code) &&
      (!needle || [e.guid,e.name,e.code,e.ifcClass,e.storey,e.type,e.material].join(" ").toLowerCase().includes(needle)));
  },[side,issue,code,query]);
  const head=details ? rawHeaders : headers;
  const values=details ? filtered.slice(0,limit).map(raw) : rows;
  const align=(i:number)=>(details ? [5,8,9,10].includes(i) : i>=3 && i<headers.length-1) ? "boq-number" : "";
  function inspect(line:ComparedLine) {
    setDetails(true);setCode(line.code);setQuery("");setIssue(false);setLimit(100);
    setOld(!!r.before && !r.after.lines.some(l=>l.code===line.code));
  }
  return <section className="card boq-results">
    <div className="row wrap boq-tabs">
      <button aria-pressed={!details} disabled={!lines.length} onClick={()=>setDetails(false)}>{t("boq.boq")} · {lines.length}</button>
      <button aria-pressed={details} onClick={()=>setDetails(true)}>{t("boq.elements")}</button>
    </div>
    {details && <div className="row wrap boq-filters" onChange={()=>setLimit(100)}>
      {r.from && <select aria-label={t("boq.version")} value={old?"old":"current"} onChange={e=>setOld(e.target.value==="old")}>
        <option value="current">V{r.to.version}</option><option value="old">V{r.from.version}</option>
      </select>}
      <select aria-label={t("boqEdit.code")} value={code} onChange={e=>setCode(e.target.value)}>
        <option value="">{t("boq.all")}</option>
        {lines.map(l=><option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}
      </select>
      <input type="search" aria-label={t("boq.search")} placeholder={t("boq.search")} value={query} onChange={e=>setQuery(e.target.value)}/>
      <label><input type="checkbox" checked={issue} onChange={e=>setIssue(e.target.checked)}/> {t("boq.review")}</label>
      <span role="status">{filtered.length}/{side.elements.length}</span>
    </div>}
    {values.length ? <div className="boq-scroll" tabIndex={0} role="region" aria-label={t(details ? "boq.elements" : "boq.boq")}>
      <table className={details ? "boq-raw" : "boq-lines"}>
        <thead><tr>{head.map((h,i)=><th key={i} scope="col" className={align(i)}>{h}</th>)}</tr></thead>
        <tbody>{values.map((row,j)=><tr key={j}>{row.map((v,i)=>
          <td key={i} className={details && i===7 && filtered[j]?.issue ? "boq-bad" : align(i)}>
            {!details && i===0 ? <button className="boq-code" onClick={()=>inspect(lines[j]!)}>{v}</button> : show(v)}
          </td>)}</tr>)}</tbody>
      </table>
    </div> : <p>{t("impact.noMatch")}</p>}
    {details && filtered.length>limit && <button onClick={()=>setLimit(n=>n+100)}>{t("impact.more")}</button>}
    <div className="small muted">{t("boq.hint")} {t("boq.math")}</div>
    <div className="small muted">{t("boq.export")}</div>
  </section>;
}
