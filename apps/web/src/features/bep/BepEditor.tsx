import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BIM_RULE_KEYS, validateBimRules, type BimAiPolicy, type BimDocumentDto, type BimDraftInput, type BimRule, type BimRuleKey, type BimStage,
} from "@sitekeep/shared";
import { Dialog } from "../../shared/ui/Dialog";
import { Icon } from "../../shared/ui/Icon";
import { ApiError } from "../../shared/api/client";
import { bepApi } from "./api";
import { conflictsWithActive, hasTemplateText, issuesOf, nextRule, permittedStages, removeSection, reorderSection } from "./documents";
import { DocumentText } from "./BepReader";
import { BepImport } from "./BepImport";
import { BepSuggestions } from "./BepSuggestions";

export function BepEditor({ projectId, documents, initial, onClose, onSaved, importing, ai }: {
  importing?: boolean; ai?: BimAiPolicy;
  projectId: string; documents: BimDocumentDto[]; initial: BimDraftInput; onClose(): void; onSaved(d: BimDocumentDto): void;
}) {
  const { t } = useTranslation(["bep", "common"]);
  const [draft, setDraft] = useState(initial);
  const [current, setCurrent] = useState(initial.sections[0].id);
  const [preview, setPreview] = useState(false);
  const [tool, setTool] = useState<"new"|"append"|"suggest"|null>(importing?"new":null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = initial !== draft;
  const index = draft.sections.findIndex(s => s.id === current);
  const section = draft.sections[index];
  const issue = issuesOf(draft, false);
  const linked = draft.rules.some(r => r.sectionId === current);
  const next = nextRule(current, draft.rules);
  const addSection = () => {
    const id = crypto.randomUUID();
    setDraft({ ...draft, sections: [...draft.sections, { id, title: "", body: "" }] });
    setCurrent(id);
  };
  const remove = () => {
    if (linked || draft.sections.length === 1 || !window.confirm(t("removeAsk"))) return;
    const updated = removeSection(draft, current);
    setCurrent(updated.sections[Math.min(index, updated.sections.length - 1)].id);
    setDraft(updated);
  };
  function change(field: "title" | "body", value: string) {
    const sections = draft.sections.map(s => s.id === current ? { ...s, [field]: value } : s);
    setDraft({ ...draft, sections });
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function close() {
    if (!busy && (!dirty || window.confirm(t("discard")))) onClose();
  }
  async function save() {
    if (busy || issue) return;
    setBusy(true);
    setError("");
    try {
      onSaved(await bepApi.save(projectId, draft));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t("conflict") + " " + e.message : (e as Error).message);
      setBusy(false);
    }
  }

  function apply(next:BimDraftInput, id:string, message:string) {
    setError("");
    setMessage(message);
    setDraft(next);
    setCurrent(id);
    setTool(null);
  }
  if (tool === "new" || tool === "append") {
    return <BepImport projectId={projectId} draft={draft} mode={tool} onApply={apply}
      replacing={documents.some(d=>d.status==="approved" && d.kind===draft.kind)}
      onClose={() => tool==="new" ? onClose() : setTool(null)} />;
  }
  if (tool === "suggest") return <BepSuggestions projectId={projectId} draft={draft} current={current}
    ai={ai} onApply={apply} onClose={()=>setTool(null)} />;

  return (
    <Dialog wide title={t(preview ? "draftPreview" : initial.id ? "edit" : "add")} onClose={close}>
      <div className="bep-editor">
        {preview ? (
          <article className="bep-paper">
            <h2>{draft.title}</h2>
            <DocumentText content={draft} />
          </article>
        ) : (
          <fieldset disabled={busy}>
            <label>{t("docTitle")}
              <input value={draft.title} maxLength={200} aria-invalid={!draft.title.trim()}
                onChange={e => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <div className="row wrap bep-tools">
              <button type="button" disabled={draft.sections.length>=40} onClick={()=>setTool("append")}>{t("appendFile")}</button>
              <button type="button" disabled={!!issue || !draft.sections.some(s=>s.body.trim())} onClick={()=>setTool("suggest")}>
                {t("suggest")}
              </button>
              <span className="spacer"/>
              <span className="badge info">{t("ruleCount",{count:draft.rules.length})}</span>
            </div>
            {message && <p className="small" role="status">{message}</p>}
            {hasTemplateText(draft) && <p className="muted small">{t("templateHint")}</p>}
            <div className="bep-compose">
              <nav aria-label={t("sections")}>
                {draft.sections.map((s, n) => (
                  <button key={s.id} type="button" className="ghost" aria-pressed={s.id === current} onClick={() => setCurrent(s.id)}>
                    <span>{n + 1}.</span>
                    {s.title || t("newClause")}
                    {(!s.title.trim() || !validateBimRules(draft.sections, draft.rules.filter(r => r.sectionId === s.id))) &&
                      <span className="badge danger">!</span>}
                  </button>
                ))}
                <button type="button" disabled={draft.sections.length >= 40} onClick={addSection}>
                  <Icon name="plus" />{t("addSection")}
                </button>
              </nav>
              <div>
                <div className="row wrap">
                  <strong>{t("section")} {index + 1} / {draft.sections.length}</strong>
                  <span className="spacer" />
                  <button type="button" className="small" aria-label={t("moveUp")} title={t("moveUp")}
                    disabled={index === 0} onClick={() => setDraft(reorderSection(draft, index, -1))}>↑</button>
                  <button type="button" className="small" aria-label={t("moveDown")} title={t("moveDown")}
                    disabled={index === draft.sections.length - 1} onClick={() => setDraft(reorderSection(draft, index, 1))}>↓</button>
                  <button type="button" className="small danger" title={linked ? t("linked") : undefined}
                    disabled={linked || draft.sections.length === 1} onClick={remove}>{t("removeSection")}</button>
                </div>
                <label>{t("sectionTitle")}
                  <input value={section.title} maxLength={160} onChange={e => change("title", e.target.value)} aria-invalid={!section.title.trim()} />
                </label>
                <label>{t("body")}
                  <textarea value={section.body} maxLength={20_000} rows={7} onChange={e => change("body", e.target.value)} />
                </label>
                <div className="row wrap">
                  <h3>{t("rules")}</h3>
                  <span className="spacer" />
                  <button type="button" disabled={!next || draft.rules.length >= 64} onClick={() =>
                    next && setDraft({ ...draft, rules: [...draft.rules, next] })}>
                    <Icon name="plus" />{t("addRule")}
                  </button>
                </div>
                <p className="muted small">{t("applyHint")} {linked && t("linked")}</p>
                {draft.rules.map((rule, n) => rule.sectionId === current &&
                  <RuleEditor key={n} draft={draft} index={n} update={r => setDraft({ ...draft,
                    rules: r ? draft.rules.map((old, i) => n === i ? r : old) : draft.rules.filter((_, i) => n !== i),
                  })} />)}
              </div>
            </div>
          </fieldset>
        )}
        {issue && <p className="error" role="alert">{t(issue)}</p>}
        {!issue && conflictsWithActive(draft, documents) && <p className="notice" role="status">{t("incompatible")}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        {dirty && <span className="small muted">{t("unsaved")}</span>}
        <span className="spacer" />
        <button type="button" disabled={busy} onClick={close}>{t("common:actions.cancel")}</button>
        <button type="button" disabled={busy} onClick={() => setPreview(!preview)}>{t(preview ? "editContent" : "preview")}</button>
        <button type="button" className="primary" disabled={!!issue || busy || (!!initial.id && !dirty)} onClick={() => void save()}>
          {t(busy ? "common:status.saving" : "save")}
        </button>
      </div>
    </Dialog>
  );
}

function RuleEditor({ draft, index, update }: { draft: BimDraftInput; index: number; update(rule?: BimRule): void }) {
  const { t } = useTranslation("bep");
  const rule = draft.rules[index];
  const others = draft.rules.filter((_, n) => n !== index);
  const extension = rule.key === "allowedExtensions";
  const max = rule.key === "maxSizeMb" ? 102400 : rule.key === "ifcScore" ? 100 : 0;
  const valid = validateBimRules(draft.sections, [rule]);
  return (
    <div className="bep-rule-fields">
      <label>{t("condition")}
        <select value={rule.key} onChange={e => {
          const replacement = nextRule(rule.sectionId, others, e.target.value as BimRuleKey, rule.stage);
          if (replacement) update(replacement);
        }}>
          {BIM_RULE_KEYS.map(k => <option key={k} value={k} disabled={!permittedStages(k, others).length}>{t(`rule.${k}`)}</option>)}
        </select>
      </label>
      <label>{t("appliesAt")}
        <select value={rule.stage} onChange={e => update({ ...rule, stage: e.target.value as BimStage })}>
          {permittedStages(rule.key, others).map(s => <option value={s} key={s}>{t(`stage.${s}`)}</option>)}
        </select>
      </label>
      {(extension || !!max) && <label>{t(extension ? "extensions" : "value")}
        <input maxLength={extension ? 1000 : 6} inputMode={extension ? "text" : "numeric"} value={rule.value}
          aria-invalid={!valid} placeholder={extension ? t("extensionHint") : t("range", { max })}
          onChange={e => update({ ...rule, value: e.target.value })} />
      </label>}
      {!valid && <span className="error small">{extension ? t("extensionHint") : t("range", { max })}</span>}
      <button type="button" className="danger small" onClick={() => update()}>{t("removeRule")}</button>
    </div>
  );
}
