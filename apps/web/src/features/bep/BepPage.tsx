import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BIM_KINDS, bimTemplate, type BimDocumentDto, type BimDraftInput, type BimKind } from "@sitekeep/shared";
import { useLoad, useProject } from "../../app/context/project";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { Dialog } from "../../shared/ui/Dialog";
import { Icon } from "../../shared/ui/Icon";
import { bepApi } from "./api";
import { conflictsWithActive, draftOf, hasTemplateText, issuesOf, registerFor, reviewAllowed, type Decision } from "./documents";
import { BepEditor } from "./BepEditor";
import { BepCompliance } from "./BepCompliance";
import { BepAiSettings } from "./BepAiSettings";
import { ActiveRules, DocumentText, History, Metadata, RuleLine, Status } from "./BepReader";
import "./bep.css";

export function BepPage() {
  const project = useProject();
  return <Workspace key={project.id} />;
}

function Workspace() {
  const project = useProject();
  const { t } = useTranslation(["bep", "common"]);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<BimDraftInput | null>(null);
  const [importing, setImporting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState(false);
  const [decision, setDecision] = useState<{ action: Decision; doc: BimDocumentDto } | null>(null);
  const [notice, setNotice] = useState("");
  const { data, error, reload, setData } = useLoad(() => bepApi.load(project.id), [project.id]);
  const kind = BIM_KINDS.find(k => k === params.get("kind")) ?? "BEP";
  const version = params.get("version");
  const section = params.get("section");
  const rulesView = params.get("view") === "rules";
  const compliance = params.get("view") === "compliance";
  const documents = data?.documents ?? [];
  const { selected: doc, versions, active, open } = registerFor(documents, kind, version);
  const editable = !error && !!data?.canCreate && !project.closedAt && !project.menu?.readOnly.includes("bep");
  const publishConflict = doc && conflictsWithActive(doc, documents);
  const template = bimTemplate(kind);
  const missing = !doc && version !== null;

  function go(params: Record<string, string>) {
    setNotice("");
    setHistory(false);
    setParams(params);
  }
  function show(doc: BimDocumentDto, id?: string) {
    go({ kind: doc.kind, version: String(doc.version), ...(id && { section: id }) });
  }
  function updated(revision: BimDocumentDto, action?: Decision) {
    setEditing(null);
    setImporting(false);
    setDecision(null);
    setData(current => current && { ...current, documents: [
      revision,
      ...current.documents.filter(d => d.id !== revision.id).map(d => d.kind === revision.kind &&
        revision.status === "approved" && d.status === "approved" ? { ...d, status: "superseded" as const } : d),
    ] });
    show(revision);
    setNotice(action ? t(`done.${action}`) : t("saved"));
    reload();
  }
  const count = documents.reduce((sum, d) => sum + (d.status === "approved" ? d.rules.length : 0), 0);
  return (
    <div className="page bep-page" data-testid="bep">
      <header className="page-header">
        <div><h1>{t("title")}</h1><p>{t("intro")}</p></div>
        <button onClick={() => { setNotice(""); setRefresh(n=>n+1); reload(); }}><Icon name="refresh" />{t("common:actions.refresh")}</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && !data && <LoadingIndicator />}
      {notice && <p role="status" className="success">{notice}</p>}
      {data && <div className="bep-layout">
        <nav className="card bep-catalog" aria-label={t("library")}>
          <h2>{t("library")}</h2>
          {BIM_KINDS.map(k => {
            const entry = registerFor(documents, k, null);
            return (
              <button key={k} aria-pressed={!rulesView && !compliance && kind === k} onClick={() => go({ kind: k })}>
                <span>{t(`kind.${k}`)}</span>
                <span className="row wrap">
                  {entry.active && <Status doc={entry.active} />}
                  {entry.open && <Status doc={entry.open} />}
                  {!entry.active && !entry.open && <span className="muted small">{t(entry.selected ? "notActive" : "none")}</span>}
                </span>
              </button>
            );
          })}
          <button aria-pressed={rulesView} onClick={() => go({ view: "rules" })}>
            <span><Icon name="check" /> {t("activeRules")}</span>
            <span className="small muted">{t("ruleCount", { count })}</span>
          </button>
          {data.canInspect && <button aria-pressed={compliance} onClick={() => go({view:"compliance"})}>
            <span><Icon name="refresh" /> {t("compliance.title")}</span>
          </button>}
          {!editable && <p className="small muted">{t("readOnly")}</p>}
          {editable && data.canInspect && data.ai && !data.ai.installed &&
            <BepAiSettings projectId={project.id} ai={data.ai} saved={reload} />}
        </nav>
        <div className="bep-workspace">
          {compliance ? (data.canInspect && !error ?
            <BepCompliance key={refresh} projectId={project.id}
              open={row=>go({kind:row.kind,version:String(row.version),section:row.sectionId})} /> :
            <div className="card">{t("inspectAdmin")}</div>) :
          rulesView ? <ActiveRules documents={documents} open={show} /> :
            missing ? <div className="card"><p role="alert">{t("missing")}</p>
              <button onClick={() => go({ kind })}>{t("browse")}</button>
            </div> :
            <>
              <div className="row wrap bep-actions">
                {doc && <button onClick={() => setHistory(true)}><Icon name="clock" />{t("history")} ({versions.length})</button>}
                {doc && <button onClick={() => window.print()}>{t("print")}</button>}
                <span className="spacer" />
                {active && active !== doc && <button onClick={() => show(active)}>{t("goActive")}</button>}
                {open && open !== doc && <button className="primary" onClick={() => show(open)}>
                  {t("openWork", { status: t(`status.${open.status}`), version: open.version })}
                </button>}
                {!open && versions[0]?.status === "rejected" && versions[0] !== doc && <button onClick={() => show(versions[0])}>
                  {t("openWork", { status: t("status.rejected"), version: versions[0].version })}
                </button>}
                {editable && !open && <button onClick={() => { setImporting(true); setEditing(draftOf(template,true)); }}>
                  {t("importFile")}
                </button>}
                {editable && !open && <button className="primary" onClick={() => setEditing(draftOf(doc ?? template, true))}>
                  <Icon name="plus" />{t(doc ? "newVersion" : "useTemplate")}
                </button>}
                {editable && doc?.canEdit && <>
                  <button onClick={() => setEditing(draftOf(doc, false))}><Icon name="pen" />{t("edit")}</button>
                  <button className="primary" disabled={!!issuesOf(doc, true)} onClick={() => setDecision({ doc, action: "submit" })}>
                    {t("action.submit")}
                  </button>
                </>}
                {editable && doc?.canReject && <button className="danger" onClick={() => setDecision({ doc, action: "reject" })}>
                  {t("action.reject")}
                </button>}
                {editable && doc?.canApprove && <button className="primary" disabled={publishConflict}
                  onClick={() => setDecision({ doc, action: "approve" })}>{t("action.approve")}</button>}
              </div>
              {doc?.canEdit && issuesOf(doc, true) && <p role="status" className="notice">{t("invalidSection")}</p>}
              {doc?.canReject && !doc.canApprove && <p className="notice">{t("independent")}</p>}
              {publishConflict && (doc?.status === "draft" || doc?.status === "review") && <p className="notice">{t("incompatible")}</p>}
              <article className="card bep-paper">
                <div className="row wrap">
                  <strong className="bep-stamp">{project.code} · {project.name}</strong>
                  <span className="spacer" />
                  {doc ? <Status doc={doc} /> : <span className="badge">{t("template")}</span>}
                </div>
                <h2>{doc?.title ?? template.title}</h2>
                {doc ? <Metadata doc={doc} /> : <p className="notice">{t("templateHint")}</p>}
                {doc && doc.status !== "approved" && <p className="muted small">{t("inactive")}</p>}
                {doc && <nav className="bep-contents" aria-label={t("sections")}>
                  {doc.sections.map((s, n) => <button key={s.id} className="link-button" onClick={() => show(doc, s.id)}>
                    {n + 1}. {s.title}
                  </button>)}
                </nav>}
                <DocumentText content={doc ?? template} jump={doc ? id => show(doc, id) : undefined} focus={section} />
              </article>
            </>}
        </div>
      </div>}
      {history && <History versions={versions} close={() => setHistory(false)} select={show} />}
      {editing && <BepEditor initial={editing} projectId={project.id} documents={documents} importing={importing} ai={data?.ai}
        onClose={() => { setEditing(null); setImporting(false); }} onSaved={updated} />}
      {decision && <DecisionDialog {...decision} onClose={() => setDecision(null)} onSaved={updated} />}
    </div>
  );
}

function DecisionDialog({ doc, action, onSaved, onClose }: {
  doc: BimDocumentDto; action: Decision; onSaved(doc: BimDocumentDto, action: Decision): void; onClose(): void;
}) {
  const { t } = useTranslation(["bep", "common"]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const valid = reviewAllowed(doc, action, comment);
  async function send() {
    if (busy || !valid) return;
    setBusy(true);
    try {
      onSaved(await bepApi.decide(doc.projectId, doc, action, comment), action);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title={t(`action.${action}`)} onClose={() => !busy && onClose()}>
      <div className="bep-decision">
        <strong>{doc.title} · V{doc.version}</strong>
        <p>{t(`confirm.${action}`)}</p>
        {action !== "reject" && hasTemplateText(doc) && <p role="status" className="notice">{t("promptWarning")}</p>}
        {action !== "reject" && <>
          {doc.rules.length > 0 ? doc.rules.map((rule, i) => <RuleLine key={i} rule={rule} />) : <p>{t("noLinked")}</p>}
          <p className="small muted">{t("combined")}</p>
        </>}
        <label>{action === "reject" ? t("reason") : t("comment") + " · " + t("optional")}
          <textarea required={action === "reject"} maxLength={1000} rows={3} disabled={busy}
            value={comment} onChange={e => setComment(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button disabled={busy} onClick={onClose}>{t("common:actions.cancel")}</button>
        <button className={action === "reject" ? "danger" : "primary"} disabled={busy || !valid}
          onClick={() => void send()}>{t(`action.${action}`)}</button>
      </div>
    </Dialog>
  );
}
