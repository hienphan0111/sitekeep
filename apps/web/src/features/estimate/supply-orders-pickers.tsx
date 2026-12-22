import {useEffect,useMemo,useState} from "react";
import {useTranslation} from "react-i18next";
import type {BoqReport,InputPrice} from "@sitekeep/shared";
import {useLoad} from "../../app/context/project";
import {api} from "../../shared/api/api";
import {get} from "../../shared/api/client";
import {formatDay} from "../../shared/lib/format";
import {documentsApi} from "../documents/api";
import {groupModels,unitLabel} from "../coordination/boq-report";
import {Grid,Pager,origins} from "./Controls";
import {norm,value} from "./calculate";
import {tr} from "./labels";
import {indexPending,whenIndexed} from "./field-dashboard";

const useLabels=()=>useTranslation("coordination",{keyPrefix:"supplyOrders"});

type ModelProps={
  id:string;version:string;setVersion:(v:string)=>void;
  report?:BoqReport;setReport:(r:BoqReport|undefined)=>void;
  line:string;setLine:(code:string)=>void;factor:string;setFactor:(s:string)=>void;unit:string;
};
export function ModelSource({id,version,setVersion,report,setReport,line,setLine,factor,setFactor,unit}:ModelProps){
  const {t}=useLabels();
  const {t:f}=useTranslation("coordination",{keyPrefix:"fieldDashboard"});
  const {data,error,reload}=useLoad(()=>api.modelVersions(id),[id]);
  const versions=useMemo(()=>groupModels(data??[]).flat(),[data]);
  const active=versions.some(v=>v.id===version)?version:"";
  const [token,retry]=useState(0),[failure,fail]=useState(""),[waiting,wait]=useState(false);
  useEffect(()=>{
    setReport(undefined);fail("");wait(false);
    if(!active)return;
    const ac=new AbortController(),{signal}=ac;
    const pause=(ms:number)=>new Promise<void>(resolve=>{
      wait(true);
      const stop=()=>{window.clearTimeout(timer);resolve();};
      const timer=window.setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},ms);
      signal.addEventListener("abort",stop,{once:true});
    });
    void whenIndexed(()=>get<BoqReport>("/projects/"+id+"/boq/report?to="+active,{signal}),signal,pause)
      .then(result=>{
        if(signal.aborted)return;
        if(result.to.id!==active)fail(f("noReport"));
        else setReport(result);
      },err=>{if(!signal.aborted)fail(indexPending(err)?f("indexing"):err.message||f("noReport"));});
    return ()=>ac.abort();
  },[active,id,token,setReport,f]);
  const lines=report?.after.lines.filter(l=>l.quantity!==null&&l.quantity>0)??[];
  const selected=lines.find(l=>l.code===line);
  if(error||failure)return <div className="ce-warning" role="alert">{error||failure}{" "}
    <button type="button" onClick={()=>error?reload():retry(n=>n+1)}>{tr("retry")}</button></div>;
  if(!data)return <p role="status">{tr("loading")}</p>;
  if(!versions.length)return <p className="ce-warning">{f("empty")}</p>;
  return <div className="so-source">
    <label>{f("version")} *
      <select data-testid="so-version" required value={active} onChange={e=>{setVersion(e.target.value);setReport(undefined);setLine("");}}>
        <option value="">{f("choose")}</option>
        {versions.map(v=><option key={v.id} value={v.id}>V{v.version} · {v.fileName} · {v.folderPath}</option>)}
      </select>
    </label>
    {active&&(!report?<p role="status">{waiting?f("preparing"):tr("loading")}</p>:!lines.length?
      <p className="ce-warning">{t("noLines")}</p>:<>
      <div className="so-pair">
        <label>{t("line")} *
          <select data-testid="so-line" required value={selected?.code??""} onChange={e=>setLine(e.target.value)}>
            <option value="">{t("chooseLine")}</option>
            {lines.map(l=><option key={l.code} value={l.code}>
              {l.code} · {l.name} · {value(l.quantity)} {unitLabel(l.unit,t("count"))}
            </option>)}
          </select>
        </label>
        <label>{t("factor")} {selected&&"("+unit+"/"+unitLabel(selected.unit,t("count"))+")"} *
          <input required data-testid="so-factor" inputMode="decimal" maxLength={24} value={factor} onChange={e=>setFactor(e.target.value)}/>
        </label>
      </div>
      <p className="muted">{f("boqRevision")} {report.revision} · {t("formula")}</p>
    </>)}
  </div>;
}

type OfferProps={id:string;offers:InputPrice[];choice:string;pick:(id:string)=>void};
export function OfferTable({id,offers,choice,pick}:OfferProps){
  const {t}=useLabels();
  const [page,go]=useState(0),[search,find]=useState("");
  const results=offers.filter(p=>norm(p.supplier+" "+p.code+" "+p.name).includes(norm(search)));
  const size=8;
  const current=Math.min(page,Math.max(Math.ceil(results.length/size)-1,0));
  const min=offers[0]?offers[0].price!+offers[0].freight:0;
  return <div className="so-offers fc-table">
    <div className="row wrap ce-tools">
      <h3 className="spacer">{t("compare")}</h3>
      {offers.length>size&&<input type="search" aria-label={tr("searchSupplier")} placeholder={tr("searchSupplier")}
        value={search} onChange={e=>{find(e.target.value);go(0);}}/>}
    </div>
    {!offers.length?<p className="ce-warning">{t("noOffers")}</p>:<>
      <p className="muted">{t("compareHint")}</p>
      {!results.length?<p>{tr("noMatches")}</p>:<Grid label={t("compare")}
        headers={[tr("supplier"),tr("date"),tr("unitPriceVnd"),tr("freightVnd"),t("delivered"),t("aboveMin"),tr("source")]}>
        {results.slice(size*current,size*current+size).map(p=>{
          const rate=p.price!+p.freight;
          return <tr className={choice===p.id?"so-picked":""} key={p.id}>
            <td><label className="ce-check"><input type="radio" name="offer" data-testid="so-quote" value={p.id}
              checked={choice===p.id} onChange={()=>pick(p.id)}/>{p.supplier}</label>
              <small>{[p.code,p.name,p.unit].filter(Boolean).join(" · ")}</small></td>
            <td data-label={tr("date")}>{p.date?formatDay(p.date):"—"}</td>
            <td data-label={tr("unitPriceVnd")} className="ce-number">{value(p.price)}</td>
            <td data-label={tr("freightVnd")} className="ce-number">{value(p.freight)}</td>
            <td data-label={t("delivered")} className="ce-number"><b>{value(rate)}</b></td>
            <td data-label={t("aboveMin")} className="ce-number">{rate===min?t("lowest"):"+"+value(rate-min)}</td>
            <td data-label={tr("source")}>{p.versionId?
              <a href={documentsApi.downloadUrl(id,p.versionId)}>{tr("originalFile")}</a>:origins()[p.source]}
              <small>{[p.sheet,p.row||""].filter(Boolean).join(" · ")}</small></td>
          </tr>;
        })}
      </Grid>}
      <Pager page={current} set={go} total={results.length} size={size}/>
    </>}
    <label className="ce-check">
      <input type="radio" name="offer" data-testid="so-manual" checked={choice==="manual"} onChange={()=>pick("manual")}/>
      {t("manual")}
    </label>
  </div>;
}
