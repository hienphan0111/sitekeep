import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BIM_STAGES, type BimComplianceDto, type BimComplianceRow, type BimStage } from "@sitekeep/shared";
import { useLoad } from "../../app/context/project";
import { formatDate, formatNumber } from "../../shared/lib/format";
import { LoadingIndicator } from "../../shared/ui/LoadingIndicator";
import { bepApi } from "./api";
import { RuleLine } from "./BepReader";
import "./compliance.css";

type Row = BimComplianceRow;
type Open = (row: Row) => void;
type Filter = Row["status"] | "all";
const order: Filter[] = ["all", "fail", "unknown", "pass", "empty", "event"];
const tones = { fail: "danger", unknown: "warn", pass: "ok", empty: "", event: "info" };

/** Count clauses, never add up unrelated units such as review records and tasks. */
export function complianceView(rows: readonly Row[], stage: BimStage | "", filter: Filter) {
  const counts = { all: 0, fail: 0, unknown: 0, pass: 0, empty: 0, event: 0 };
  const visible = rows.filter(row => {
    if (stage && row.stage !== stage) return false;
    counts.all++;
    counts[row.status]++;
    return filter === "all" || filter === row.status;
  }).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)
    || BIM_STAGES.indexOf(a.stage) - BIM_STAGES.indexOf(b.stage));
  return { counts, visible };
}

export function BepCompliance({ projectId, open }: { projectId: string; open: Open }) {
  const { t } = useTranslation(["bep", "common"]);
  const { data, error, reload } = useLoad(() => bepApi.compliance(projectId), [projectId]);
  if (error) return <section className="card">
    <p className="error" role="alert">{error}</p>
    <button type="button" onClick={reload}>{t("common:actions.refresh")}</button>
  </section>;
  if (!data || data.projectId !== projectId) return <LoadingIndicator />;
  return <ComplianceReport report={data} open={open} />;
}

export function ComplianceReport({ report, open }: { report: BimComplianceDto; open: Open }) {
  const { t } = useTranslation("bep");
  const [stage, setStage] = useState<BimStage | "">("");
  const [filter, setFilter] = useState<Filter>("all");
  const { counts, visible } = complianceView(report.rows, stage, filter);
  return (
    <section className="card bep-paper bep-compliance">
      <div className="row wrap">
        <h2>{t("compliance.title")}</h2>
        <span className="spacer" />
        <time className="small muted" dateTime={report.checkedAt}>
          {t("compliance.checked", { time: formatDate(report.checkedAt) })}
        </time>
      </div>
      {!report.rows.length ? <p>{t("noRules")} {t("applyHint")}</p> : <>
        <p>{t("compliance.scope")}</p>
        <details className="small muted">
          <summary>{t("compliance.basis")}</summary>
          <ul>
            <li>{t("compliance.files")}</li>
            <li>{t("compliance.models")}</li>
            <li>{t("compliance.books")}</li>
            <li>{t("compliance.meaning")}</li>
          </ul>
        </details>
        <div className="bep-outcomes" role="group" aria-label={t("compliance.filter")}>
          {order.map(key => <button type="button" key={key} data-outcome={key} aria-pressed={filter === key}
            onClick={() => setFilter(filter === key ? "all" : key)}>
            <strong>{formatNumber(counts[key])}</strong>
            <span>{t(`compliance.status.${key}`)}</span>
          </button>)}
        </div>
        <div className="row wrap">
          <select aria-label={t("appliesAt")} value={stage} onChange={e => setStage(e.target.value as BimStage | "")}>
            <option value="">{t("allSteps")}</option>
            {BIM_STAGES.map(s => <option key={s} value={s}>{t(`stage.${s}`)}</option>)}
          </select>
          <span className="spacer" />
          <span className="small muted" role="status">
            {t("compliance.shown", { shown: visible.length, total: counts.all })}
          </span>
        </div>
        {!visible.length && <p>{t("compliance.noMatch")}</p>}
        {visible.map(row => <Finding key={[row.kind, row.version, row.stage, row.key].join("/")} row={row} open={open} />)}
      </>}
    </section>
  );
}

function Finding({ row, open }: { row: Row; open: Open }) {
  const { t } = useTranslation("bep");
  const hasCounts = row.passed + row.failed + row.unknown > 0;
  return (
    <article className="bep-reference">
      <div className="bep-check">
        <RuleLine rule={row} />
        <span className={"badge " + tones[row.status]}>{t(`compliance.status.${row.status}`)}</span>
      </div>
      <button type="button" className="link-button" onClick={() => open(row)}>
        {t(`kind.${row.kind}`)} · V{row.version} · §{row.sectionNumber}
      </button>
      {hasCounts && <div className="bep-meta small">
        <span>{t("compliance.passed", { n: formatNumber(row.passed) })}</span>
        <span>{t("compliance.failed", { n: formatNumber(row.failed) })}</span>
        {row.unknown > 0 && <span>{t("compliance.unknown", { n: formatNumber(row.unknown) })}</span>}
      </div>}
      {row.status === "event" && <p className="small muted">{t("compliance.eventHint")}</p>}
      {row.status === "unknown" && !hasCounts && <p className="small muted">{t("compliance.disabled")}</p>}
      {row.unknown > 0 && <p className="small muted">
        {t(row.key === "ifcScore" ? "compliance.ifcHint" : "compliance.logHint")}
      </p>}
      {row.samples.length > 0 && <details className="small">
        <summary>{t(row.failed ? "compliance.failSamples" : "compliance.missingSamples")} ({row.samples.length})</summary>
        <ul>{row.samples.map((sample, i) => <li key={i}>{sample}</li>)}</ul>
      </details>}
    </article>
  );
}
