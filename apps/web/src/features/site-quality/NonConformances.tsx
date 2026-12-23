import {useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {SiteInspection,SiteNcr,SiteCommand} from "@sitekeep/shared";
import {formatDay,formatDate} from "../../shared/lib/format";
import {Grid,Pager} from "../estimate/Controls";
import {Report} from "../nni/ReportActions";
import type {SiteTools} from "./tools";
import {filterNcr,isLate,ncrActions,priorities,today,type NcrAction} from "./ncr-register";
import {NcrEditor,NcrReview} from "./ncr-dialogs";
import "../estimate/field-cert.css";
import "./ncr-register.css";

type Panel={mode:"edit";entry?:SiteNcr}|{mode:Exclude<NcrAction,"edit">|"details";entry:SiteNcr};
const useLabels=()=>useTranslation("coordination",{keyPrefix:"siteNcr"});

export function NonConformances({tools}:{tools:SiteTools}){
  return <Register key={tools.id+"/"+tools.selected} tools={tools}/>;
}

function Register({tools}:{tools:SiteTools}){
  const {t}=useLabels();
  const {view}=tools;
  const day=today();
  const entries=useMemo(()=>view.entries.filter((e):e is SiteNcr=>e.kind==="ncr")
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[view.entries]);
  const inspections=useMemo(()=>view.entries.filter((e):e is SiteInspection=>e.kind==="ir"||e.kind==="mir"),[view.entries]);
  const sources=new Map(inspections.map(e=>[e.id,e]));
  const people=new Map(view.members.map(m=>[m.id,m.name]));
  const selected=entries.find(e=>e.id===tools.selected);
  const [panel,open]=useState<Panel|undefined>(()=>selected?{mode:"details",entry:selected}:undefined);
  const [filters,change]=useState<Parameters<typeof filterNcr>[1]>({});
  const [page,go]=useState(()=>selected?Math.floor(entries.indexOf(selected)/30):0);
  const matches=filterNcr(entries,filters,people,new Map(inspections.map(e=>[e.id,e.code+" "+e.title])),day);
  const current=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1));
  const update=(f:typeof filters)=>{change({...filters,...f});go(0);};
  const shared={tools:{...tools,send:async (cmd:SiteCommand)=>{
    await tools.send(cmd);
    change({});go(0);
  }},close:()=>open(undefined)};
  const headers=(["code","title","assignee","due","priority","status","actions"] as const).map(k=>t(k));
  return <section className="card ce-panel fc-table ncr-register">
    <div className="row wrap ce-tools">
      <h2 className="spacer">{t("heading")}</h2>
      {(view.admin||view.editor)&&<button className="primary" data-testid="ncr-new" onClick={()=>open({mode:"edit"})}>{t("new")}</button>}
    </div>
    <p className="muted">{t("hint")}</p>
    {!!entries.length&&<div className="row wrap ce-tools">
      <input type="search" data-testid="ncr-search" placeholder={t("search")} aria-label={t("search")}
        value={filters.query??""} onChange={e=>update({query:e.target.value})}/>
      <select data-testid="ncr-status" aria-label={t("status")} value={filters.status??""} onChange={e=>update({status:e.target.value})}>
        <option value="">{t("allStatuses")}</option>
        {(["draft","open","remedied","closed"] as const).map(s=><option key={s} value={s}>{tools.status(s)}</option>)}
      </select>
      <select aria-label={t("priority")} value={filters.priority??""} onChange={e=>update({priority:e.target.value})}>
        <option value="">{t("allPriorities")}</option>
        {priorities.map(p=><option key={p} value={p}>{t(p)}</option>)}
      </select>
      <select aria-label={t("assignee")} value={filters.assigneeId??""} onChange={e=>update({assigneeId:e.target.value})}>
        <option value="">{t("allAssignees")}</option>
        {view.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <label className="ce-check"><input data-testid="ncr-late" type="checkbox" checked={filters.late??false}
        onChange={e=>update({late:e.target.checked})}/>{t("lateOnly")}</label>
      {Object.values(filters).some(Boolean)&&<button className="small" onClick={()=>{change({});go(0);}}>{t("clear")}</button>}
      <b>{matches.length} / {entries.length}</b>
    </div>}
    {!matches.length?<p>{t(entries.length?"noMatches":"empty")}</p>:
      <Grid headers={headers} label={t("heading")}>
        {matches.slice(current*30,current*30+30).map(e=>{
          const source=e.inspectionId?sources.get(e.inspectionId):undefined;
          const name=people.get(e.assigneeId)??t("inactive");
          return <tr key={e.id} data-testid="ncr-row" className={selected===e?"ncr-selected":undefined}>
            <td><b>{e.code}</b><small>{formatDay(e.date)}</small>
              {source&&<button className="small" data-testid="ncr-source" onClick={()=>tools.open(source)}>{source.code}</button>}</td>
            <td className="ce-text">{e.title}<small>{e.location}</small></td>
            <td data-label={headers[2]}>{name}</td>
            <td data-label={headers[3]}>{formatDay(e.due)}{isLate(e,day)&&<small className="ce-warn">{t("late")}</small>}</td>
            <td data-label={headers[4]}><span className={"fc-status "+(e.priority==="critical"?"rejected":"")}>{t(e.priority)}</span></td>
            <td data-label={headers[5]}><span className={"fc-status "+(e.status==="closed"?"approved":"")}>{tools.status(e.status)}</span></td>
            <td><div className="fc-actions">
              <button className="small" data-testid="ncr-details" onClick={()=>open({mode:"details",entry:e})}>{t("details")}</button>
              {ncrActions(e,view).map(mode=><button key={mode} data-testid={"ncr-"+mode}
                className={mode==="edit"||mode==="reopen"?"small":"small primary"} onClick={()=>open({mode,entry:e})}>{t(mode)}</button>)}
              <NcrPrint entry={e} name={name} state={tools.status(e.status)} source={source}/>
            </div></td>
          </tr>;
        })}
      </Grid>}
    <Pager total={matches.length} set={go} page={current}/>
    {panel?.mode==="edit"&&<NcrEditor {...shared} inspections={inspections} entry={panel.entry}/>}
    {panel&&panel.mode!=="edit"&&<NcrReview {...shared} mode={panel.mode} entry={panel.entry}/>}
  </section>;
}

function NcrPrint({entry:e,source,name,state}:{entry:SiteNcr;source?:SiteInspection;name:string;state:string}){
  const {t}=useLabels();
  const link=e.evidence.link;
  const rows=[
    [t("code"),e.code],[t("title"),e.title],[t("date"),formatDay(e.date)],[t("author"),e.author],
    [t("inspection"),source?source.code+" · "+source.title:t("none")],[t("location"),e.location],
    [t("note"),e.note],[t("priority"),t(e.priority)],[t("assignee"),name],[t("due"),formatDay(e.due)],
    [t("status"),state],[t("photos"),e.evidence.photos.length]
  ];
  if(link){
    rows.push([t("model"),link.versionId]);
    if(link.guid)rows.push([t("guid"),link.guid]);
    if(link.task)rows.push([t("task"),link.task],[t("revision"),link.revision]);
  }
  return <div data-testid="ncr-print" className="fc-actions">
    <Report compact paperClassName="ncr-paper" title={t("heading")+" · "+e.code} info={e.title}
      headers={[t("field"),t("value")]} widths={[31,69]} rows={rows}
      signatures={[t("assignee"),t("verifier")]} sections={()=>[{
        title:t("history"),headers:(["time","by","event","reason","photos"] as const).map(k=>t(k)),widths:[19,18,19,35,9],
        rows:e.history.map(h=>[formatDate(h.at),h.by,t(`events.${h.action}` as const),h.note,h.photos.length])
      }]}/>
  </div>;
}
