import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  IFC_DISCIPLINES, type DesignChangeInput, type DesignChangeOptions, type DesignPerson,
  type IfcDiscipline, type ModelImpactDto,
} from "@sitekeep/shared";
import { Dialog } from "../../../shared/ui/Dialog";
import { affectedDisciplines, signedEstimate, toggleFiltered } from "../change-form";
import { matchesChange } from "../model-impact";
import "./design-change-form.css";

type Props = {
  data: ModelImpactDto;
  options: DesignChangeOptions;
  onClose(): void;
  onSubmit(input: DesignChangeInput): Promise<void>;
};

const personName = (person: DesignPerson) => [person.name, person.company].filter(Boolean).join(" · ");

export function DesignChangeForm({ data, options, onClose, onSubmit }: Props) {
  const { t, i18n } = useTranslation("coordination");
  const { t: common } = useTranslation("common");
  const { from, to, rows } = data;
  const { members, approvers, drawings } = options;
  const [guids, setGuids] = useState<string[]>([]);
  const [drawingVersionIds, setDrawings] = useState<string[]>([]);
  const [manual, setManual] = useState<IfcDiscipline[]>();
  const [cost, setCost] = useState("");
  const [schedule, setSchedule] = useState("");
  const [preview, setPreview] = useState<DesignChangeInput>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = useMemo(() => rows.filter(r => !r.ambiguous), [rows]);
  const inferred = useMemo(() => affectedDisciplines(available, guids), [available, guids]);
  const disciplines = manual ?? inferred;
  const costVnd = signedEstimate(cost, 1e15);
  const days = signedEstimate(schedule, 36500);
  const blocked = !approvers.length || approvers.some(p => p.id === options.userId);
  const valid = !blocked && guids.length > 0 && disciplines.length > 0 && costVnd !== undefined && days !== undefined;
  const summary = t("proposal.summary", { elements: guids.length, drawings: drawingVersionIds.length });
  const owner = members.find(p => p.id === preview?.ownerId);
  const source = <div className="proposal-source"><b>{from.fileName}</b><span>V{from.version} → V{to.version}</span></div>;
  const chain = <div className="proposal-chain">
    <b>{t("proposal.chain")}</b>
    <ol>{approvers.map(p => <li key={p.id}>{personName(p)}</li>)}</ol>
  </div>;
  const fmt = new Intl.NumberFormat(i18n.language, { signDisplay: "exceptZero" });
  const estimate = (n: number | null) => n === null ? t("proposal.unknown") : fmt.format(n);

  function review(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid || busy) return;
    const values = new FormData(e.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "").trim();
    for (const name of ["title", "justification", "impact"]) {
      if (!text(name)) {
        const field = e.currentTarget.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
        field.value = "";
        field.reportValidity();
        return;
      }
    }
    setError("");
    setPreview({
      from: from.versionId, to: to.versionId, revision: options.revision,
      title: text("title"), justification: text("justification"), impact: text("impact"),
      ownerId: text("ownerId"), dueDate: text("dueDate"), costVnd, days, disciplines, drawingVersionIds, guids,
    });
  }

  async function send() {
    if (!preview || busy || !valid || !owner) return;
    setBusy(true);
    setError("");
    try { await onSubmit(preview); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }

  // The report is a CSS container. Portal both layers so fixed overlays cover the viewport.
  return createPortal(<>
    <Dialog wide title={t("proposal.create")} onClose={() => { if (!preview && !busy) onClose(); }}>
      <form className="design-proposal" onSubmit={review}>
        {source}
        <div className="proposal-layout">
          <section>
            <label>{t("proposal.subject")}
              <input autoFocus name="title" required maxLength={200} />
            </label>
            <label>{t("proposal.why")}
              <textarea name="justification" required maxLength={2000} rows={2} />
            </label>
            <div className="proposal-pair">
              <label>{t("proposal.owner")}
                <select required name="ownerId" defaultValue="">
                  <option value="">—</option>
                  {members.map(p => <option key={p.id} value={p.id}>{personName(p)}</option>)}
                </select>
              </label>
              <label>{t("proposal.due")}<input name="dueDate" type="date" required /></label>
            </div>
            <div className="proposal-pair">
              <label>{t("proposal.cost")}
                <input name="costVnd" placeholder={t("proposal.unknown")} value={cost}
                  aria-invalid={costVnd === undefined} onChange={e => setCost(e.target.value)} />
              </label>
              <label>{t("proposal.days")}
                <input name="days" placeholder={t("proposal.unknown")} value={schedule}
                  aria-invalid={days === undefined} onChange={e => setSchedule(e.target.value)} />
              </label>
            </div>
            {costVnd === undefined && <span className="error" role="alert">{t("proposal.costError")}</span>}
            {days === undefined && <span className="error" role="alert">{t("proposal.daysError")}</span>}
            <span className="small muted">{t("proposal.estimateHint")}</span>
            <label>{t("proposal.impact")}
              <textarea required name="impact" maxLength={2000} rows={3} placeholder={t("proposal.impactHint")} />
            </label>
            {chain}
          </section>
          <section>
            <ElementPicker rows={available} selected={guids} onSelect={setGuids} />
            {available.length < rows.length && <small className="muted">{t("proposal.omitted", { n: rows.length - available.length })}</small>}
            <div className="proposal-heading">
              <b>{t("proposal.disciplines")}</b>
              {manual && <button type="button" className="small ghost" onClick={() => setManual(undefined)}>{t("proposal.auto")}</button>}
            </div>
            <div className="proposal-disciplines" role="group" aria-label={t("proposal.disciplines")}>
              {IFC_DISCIPLINES.map(d => <label key={d}>
                <input type="checkbox" name="discipline" value={d} checked={disciplines.includes(d)}
                  onChange={e => setManual(e.target.checked ? [...disciplines, d] : disciplines.filter(k => k !== d))} />
                {t(`scan.${d}`)}
              </label>)}
            </div>
            <DrawingPicker rows={drawings} selected={drawingVersionIds} onSelect={setDrawings} />
          </section>
        </div>
        {blocked && <div className="error" role="alert">{t("proposal.blocked")}</div>}
        <div className="dialog-actions">
          <span role="status">{!guids.length || !disciplines.length ? t("proposal.required") : summary}</span>
          <button type="button" onClick={onClose}>{common("actions.cancel")}</button>
          <button type="submit" data-testid="proposal-preview" className="primary" disabled={!valid || busy}>{t("proposal.preview")}</button>
        </div>
      </form>
    </Dialog>
    {preview && <Dialog layer="confirm" title={t("proposal.confirm")} onClose={() => { if (!busy) setPreview(undefined); }}>
      <div className="design-proposal">
        {source}
        <h3>{preview.title}</h3>
        <p>{preview.disciplines.map(d => t(`scan.${d}`)).join(", ")}</p>
        <p>{owner ? personName(owner) : "—"} · {preview.dueDate}</p>
        <PreviewDetails input={preview} rows={available} drawings={drawings} summary={summary} />
        <div className="proposal-pair">
          <div>{t("proposal.cost")}<br /><strong>{estimate(preview.costVnd)}</strong></div>
          <div>{t("proposal.days")}<br /><strong>{estimate(preview.days)}</strong></div>
        </div>
        <p>{t("proposal.locked")}</p>
        {chain}
        {error && <div role="alert" className="error">{error}</div>}
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={() => setPreview(undefined)}>{common("actions.back")}</button>
          <button type="button" disabled={busy || !valid || !owner} className="primary" onClick={() => void send()}>
            {busy ? common("status.saving") : t("proposal.send")}
          </button>
        </div>
      </div>
    </Dialog>}
  </>, document.body);
}

function PreviewDetails({ input, rows, drawings, summary }: {
  input: DesignChangeInput;
  rows: ModelImpactDto["rows"];
  drawings: DesignChangeOptions["drawings"];
  summary: string;
}) {
  const { t } = useTranslation("coordination");
  const ids = new Set(input.guids);
  const refs = new Set(input.drawingVersionIds);
  return <details className="proposal-preview">
    <summary>{t("impact.details")} · {summary}</summary>
    <div>
      <b>{t("proposal.why")}</b>
      <p>{input.justification}</p>
      <b>{t("proposal.impact")}</b>
      <p>{input.impact}</p>
      {refs.size > 0 && <>
        <b>{t("proposal.drawings")}</b>
        <ul>{drawings.filter(d => refs.has(d.versionId)).map(d =>
          <li key={d.versionId}>{d.fileName} · V{d.version} · {d.folderPath}</li>)}</ul>
      </>}
      <b>{t("proposal.elements")}</b>
      <ul>{rows.filter(r => ids.has(r.guid)).map(r =>
        <li key={r.guid}>{t(`impact.${r.kind}`)} · {r.name || r.ifcClass} · {r.guid}</li>)}</ul>
    </div>
  </details>;
}

type Selection = { selected: string[]; onSelect(ids: string[]): void };

function ElementPicker({ rows, selected, onSelect }: Selection & { rows: ModelImpactDto["rows"] }) {
  const { t } = useTranslation("coordination");
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const [limit, setLimit] = useState(50);
  const selection = useMemo(() => new Set(selected), [selected]);
  const matches = useMemo(() => rows.filter(r => (!only || selection.has(r.guid)) &&
    matchesChange(r, "all", "all", undefined, query)), [rows, only, selection, query]);
  const next = toggleFiltered(selected, matches.map(r => r.guid), 200);
  const clearing = next && next.length < selected.length;
  return <>
    <div className="proposal-heading">
      <b>{t("proposal.elements")} · {selected.length}/200</b>
      <label className="proposal-check">
        <input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} />
        {t("proposal.selectedOnly")}
      </label>
    </div>
    <input type="search" aria-label={t("impact.search")} placeholder={t("impact.search")}
      value={query} onChange={e => { setQuery(e.target.value); setLimit(50); }} />
    <div className="proposal-list">
      {matches.slice(0,limit).map(r => <label key={r.guid}>
        <input type="checkbox" name="guid" value={r.guid} checked={selection.has(r.guid)}
          disabled={!selection.has(r.guid) && selected.length >= 200}
          onChange={() => onSelect(toggleFiltered(selected, [r.guid], 200)!)} />
        <span><b>{t(`impact.${r.kind}`)}</b> · {r.name || r.ifcClass} · {r.storey ?? t("impact.noFloor")}
          <small>{r.ifcClass} · {r.guid}</small>
        </span>
      </label>)}
      {!matches.length && <span className="muted">{t("proposal.noMatches")}</span>}
      {matches.length > limit && <button type="button" className="small" onClick={() => setLimit(limit+50)}>{t("impact.more")}</button>}
    </div>
    {next ? <button type="button" className="small" disabled={!matches.length} data-testid="proposal-select-filtered"
      onClick={() => onSelect(next)}>{t(clearing ? "proposal.clearFiltered" : "proposal.selectFiltered", { n: matches.length })}</button>
      : <small className="muted">{t("proposal.limit")}</small>}
  </>;
}

function DrawingPicker({ rows, selected, onSelect }: Selection & { rows: DesignChangeOptions["drawings"] }) {
  const { t } = useTranslation("coordination");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const matches = rows.filter(r => [r.fileName, r.folderPath].some(v => v.toLowerCase().includes(query.trim().toLowerCase())));
  return <>
    <b>{t("proposal.drawings")} · {selected.length}/30</b>
    {!rows.length ? <small className="muted">{t("proposal.noDrawings")}</small> : <>
      <input type="search" aria-label={t("proposal.searchDrawings")} placeholder={t("proposal.searchDrawings")}
        value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} />
      <div className="proposal-list proposal-drawings">
        {matches.slice(0,limit).map(r => <label key={r.versionId}>
          <input type="checkbox" name="drawingVersionId" value={r.versionId} checked={selected.includes(r.versionId)}
            disabled={!selected.includes(r.versionId) && selected.length >= 30}
            onChange={() => onSelect(toggleFiltered(selected, [r.versionId], 30)!)} />
          <span>{r.fileName} · V{r.version}<small>{r.folderPath}</small></span>
        </label>)}
        {!matches.length && <span className="muted">{t("proposal.noMatches")}</span>}
        {matches.length > limit && <button type="button" className="small" onClick={() => setLimit(limit+30)}>{t("impact.more")}</button>}
      </div>
    </>}
  </>;
}
