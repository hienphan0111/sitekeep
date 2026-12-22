import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { type IfcScanReport, type IfcScanSummary, type IfcScanPair, type IssueDto } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { useLabel } from "../../../i18n";
import { api, formatDate } from "../../../shared/api/api";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { Report as Export } from "../../nni/ReportActions";
import { NewIssueDialog } from "./NewIssueDialog";
import { compatibleScans, compareScans, groupPairs, issueKey, pairViewpoint, summarizeRows, type PairState } from "../ifc-scan";

function versions(r: IfcScanSummary) {
  return r.models.map((m, i) => "[" + (i + 1) + "] " + m.fileName + " V" + m.version).join(" × ");
}

export function ScanLifecycle({ report }: { report: IfcScanReport }) {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const history = useLoad(() => api.ifcScans(project.id), [project.id]);
  const [watching, setWatching] = useState(report.watching);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [base, setBase] = useState<string>();
  const choices = compatibleScans(report, history.data ?? []);
  const selected = base ?? choices[0]?.id ?? "";
  async function toggle() {
    setSaving(true);
    setError("");
    try {
      const updated = await api.watchIfcScan(project.id, report.id, !watching);
      setWatching(updated.enabled);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  return <>
    <div className="scan-watch row wrap">
      {report.autoSourceId ?
        <Link to={`/projects/${project.id}/coordination/scans/${report.autoSourceId}`}>{t("scan.automatic")} · {t("scan.root")}</Link> :
        <>
          {watching && <span className="badge ok">{t("scan.tracked")}</span>}
          {report.canWatch && <button data-testid="scan-watch" disabled={saving} onClick={() => void toggle()}>
            {t(watching ? "scan.stop" : "scan.watch")}
          </button>}
        </>}
      {choices.length > 0 && <label>{t("scan.compare")}
        <select value={selected} onChange={e => setBase(e.target.value)}>
          <option value="">{t("scan.standalone")}</option>
          {choices.map(r => <option key={r.id} value={r.id}>{formatDate(r.createdAt)} · {versions(r)}</option>)}
        </select>
      </label>}
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {history.error ? <p className="error">{history.error}</p> : !history.data ? <LoadingIndicator /> :
      <Comparison key={selected} report={report} base={selected} />}
  </>;
}

function Comparison({ report, base }: { report: IfcScanReport; base: string }) {
  const project = useProject();
  const { data, error } = useLoad(async () => ({
    previous: base ? await api.ifcScan(project.id, base) : null,
    versions: await api.modelVersions(project.id),
    members: await api.members(project.id),
    companies: await api.projectCompanies(project.id),
  }), [project.id, base]);
  const issues = useLoad(() => api.issues(project.id), [project.id]);
  if (error || issues.error) return <p className="error" role="alert">{error || issues.error}</p>;
  if (!data || !issues.data) return <LoadingIndicator />;
  return <Dashboard report={report} previous={data.previous} issues={issues.data} reload={issues.reload}
    files={new Map(data.versions.map(v => [v.id, v.fileId]))}
    units={new Map(data.companies.map(c => [c.id, c.name]))}
    members={new Map(data.members.map(m => [m.userId, m.companyName]))} />;
}

type Props = {
  report: IfcScanReport;
  previous: IfcScanReport | null;
  issues: IssueDto[];
  reload(): void;
  files: Map<string, string>;
  units: Map<string, string>;
  members: Map<string, string | null>;
};

function Dashboard({ report, previous, issues, files, units, members, reload }: Props) {
  const { t, i18n } = useTranslation("coordination");
  const label = useLabel();
  const project = useProject();
  const [filter, setFilter] = useState<PairState | "all">("all");
  const [discipline, setDiscipline] = useState("");
  const [unit, setUnit] = useState("");
  const [limit, setLimit] = useState(40);
  const [creating, setCreating] = useState<number | null>(null);
  const rows = useMemo(() => {
    const linked = new Map<string, IssueDto>();
    for (const issue of issues) {
      if (!issue.labels?.includes("NNI-IFC") || !issue.viewpoint) continue;
      const key = issueKey(issue.viewpoint, files);
      if (key && !linked.has(key)) linked.set(key, issue);
    }
    const names = new Map<string, string>();
    for (const r of [report, previous]) {
      if (!r) continue;
      for (const group of groupPairs(r.models, r.pairs)) {
        const name = group.disciplines.map(d => t(`scan.${d}`)).join(" × ");
        for (const index of group.indices) names.set(r.id + index, name);
      }
    }
    return compareScans(report, previous).map((row, id) => {
      const issue = linked.get(row.key);
      const unit = (issue?.assigneeCompanyId ? units.get(issue.assigneeCompanyId) : members.get(issue?.assigneeUserId ?? "")) || t("scan.noUnit");
      return { ...row, id, issue, unit, discipline: names.get(row.report.id + row.index)! };
    });
  }, [report, previous, issues, files, units, members, t]);
  const today = new Date().toLocaleDateString("sv-SE");
  const stats = summarizeRows(rows, today);
  const states: PairState[] = previous ? ["added", "persisting", "resolved"] : ["baseline"];
  const totals = states.map(state => ({ state, n: rows.filter(r => r.state === state).length }));
  const filtered = rows.filter(r => (filter === "all" || r.state === filter) && (!discipline || discipline === r.discipline) && (!unit || unit === r.unit));
  const linked = rows.filter(r => r.issue);
  const closed = linked.filter(r => r.issue?.status === "closed").length;
  const current = creating === null ? null : rows[creating];
  function measure(pair: IfcScanPair) {
    const distance = (Math.abs(pair.distance) * 1000).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
    return pair.distance === 0 ? t("scan.touch") : t(pair.distance < 0 ? "scan.depth" : "scan.gap", { distance });
  }
  function name(side: IfcScanPair["a"]) { return side.name || side.ifcClass; }
  function detail(r: IfcScanReport, side: IfcScanPair["a"]) {
    const model = r.models[side.model]!;
    return [model.fileName + " V" + model.version, side.ifcClass, side.storey, side.system, side.globalId].filter(Boolean).join(" · ");
  }
  const position = (pair: IfcScanPair) => "XYZ (m) " + pair.point.map(n => n.toFixed(3)).join(" / ");
  const issueLabel = (i: IssueDto) => "#" + i.number + " · " + label("issueStatus", i.status);
  const complete = t("scan.complete", { n: closed, total: linked.length });
  const info = [
    [formatDate(report.createdAt), t(`scan.${report.type}`), t("scan.threshold", { mm: report.toleranceMm })].join(" · "),
    t("scan.current") + " · " + versions(report),
    previous && t("scan.compare") + " · " + formatDate(previous.createdAt) + " · " + versions(previous),
    [...totals.map(s => t(`scan.${s.state}`) + " " + s.n), complete].join(" · "),
  ].filter(Boolean).join("\n");
  function breakdown(by: "discipline" | "unit") {
    const entries = by === "unit" ? stats.byUnit : stats.byDiscipline;
    const chosen = by === "unit" ? unit : discipline;
    const select = by === "unit" ? setUnit : setDiscipline;
    return <section className="card scan-breakdown">
      <table>
        <thead><tr><th>{t(`scan.${by}`)}</th>
          <th>{t("scan.total")}</th><th>{t("scan.linked")}</th><th>{t("scan.closed")}</th><th>{t("scan.overdue")}</th>
        </tr></thead>
        <tbody>{[...entries].map(([key, s]) => <tr key={key}>
          <td><button className={chosen === key ? "small primary" : "small"} aria-pressed={chosen === key}
            onClick={() => { select(chosen === key ? "" : key); setLimit(40); }}>{key}</button></td>
          <td>{s.total}</td><td>{s.linked}</td><td>{s.closed}</td><td className={s.overdue ? "error" : ""}>{s.overdue}</td>
        </tr>)}</tbody>
      </table>
    </section>;
  }
  return <>
    <div className="row wrap scan-tools">
      <h2>{t("scan.progress")}</h2>
      <button className="small" onClick={reload}>{t("scan.refresh")}</button>
      <span className="spacer" />
      <span className="muted small">{t("scan.allRows")}</span>
      <Export title={t("scan.report")} info={info} wide widths={[11, 10, 25, 15, 11, 10, 9, 9]}
        printRows={rows.map(({ state, discipline, pair, report: source, unit, issue }) => [
          t(`scan.${state}`), discipline,
          [pair.a, pair.b].map(s => "[" + (s.model + 1) + "] V" + source.models[s.model]!.version + " · " + name(s) + "\n" + s.globalId).join("\n"),
          measure(pair) + "\n" + position(pair), unit, issue ? issueLabel(issue) : t("scan.unlinked"),
          issue?.assigneeName ?? "—", issue?.dueDate ?? "—",
        ])}
        headers={[t("scan.status"), t("scan.discipline"), t("scan.pair"), t("scan.details"), t("scan.unit"), t("scan.issueState"), t("scan.owner"), t("scan.due")]}
        rows={rows.map(({ state, discipline, pair, report: source, unit, issue }) => [
          t(`scan.${state}`), discipline, [pair.a, pair.b].map(side => name(side) + " · " + detail(source,side)).join("\n"),
          measure(pair) + "\n" + position(pair), unit, issue ? issueLabel(issue) : t("scan.unlinked"),
          issue?.assigneeName ?? "", issue?.dueDate ?? "",
        ])} />
    </div>
    <div className="scan-metrics">
      {totals.map(({ state, n }) => <button key={state} data-state={state} aria-pressed={filter === state}
        onClick={() => { setFilter(filter === state ? "all" : state); setLimit(40); }}><span>{t(`scan.${state}`)}</span><b>{n}</b></button>)}
      <div className="card"><span>{complete}</span><progress aria-label={complete} value={closed} max={linked.length || 1} /></div>
    </div>
    {previous && <p className="muted small">{t("scan.note")} {t("scan.unchanged")}</p>}
    {rows.length > 0 && <div className="scan-breakdowns">{breakdown("discipline")}{breakdown("unit")}</div>}
    <div className="row wrap scan-tools">
      <strong>{t("scan.details")} · {filtered.length} / {rows.length}</strong>
      {(filter !== "all" || unit || discipline) && <button className="small" onClick={() => {
        setFilter("all"); setUnit(""); setDiscipline(""); setLimit(40);
      }}>{t("scan.all")}</button>}
    </div>
    {!filtered.length && <p>{t(rows.length ? "scan.noMatch" : "scan.none")}</p>}
    {filtered.slice(0, limit).map(({ id, index, state, report: source, pair, issue }) => {
      const view = pairViewpoint(source.models, pair);
      const params = new URLSearchParams({ v: view.fileVersionIds.join(","), scan: source.id, pair: String(index) });
      return <article className="card scan-pair" key={id} data-state={state}>
        <div><strong>#{index + 1} · {t(`scan.${state}`)}</strong>
          <span className={"badge " + (pair.distance < 0 ? "danger" : "warn")}>{measure(pair)}</span>
          <small>{position(pair)}</small></div>
        <div>{[pair.a, pair.b].map(side => <div key={side.model} className="scan-side">
          <strong>{name(side)}</strong><small>{detail(source, side)}</small>
        </div>)}</div>
        <div className="row wrap">
          <Link className="btn" to={`/projects/${project.id}/viewer?${params}`}>{t(state === "resolved" ? "scan.reference" : "scan.open3d")}</Link>
          {issue ? <Link className="btn" to={`/projects/${project.id}/issues/${issue.id}`}>{issueLabel(issue)} {issue.assigneeName}</Link>
            : state !== "resolved" && <button className="primary" onClick={() => setCreating(id)}>{t("scan.issue")}</button>}
        </div>
      </article>;
    })}
    {filtered.length > limit && <button onClick={() => setLimit(limit + 40)}>{t("scan.more")}</button>}
    {current && <NewIssueDialog
      initialTitle={`[IFC] ${name(current.pair.a)} × ${name(current.pair.b)}`.slice(0, 300)}
      scan={{
        description: [measure(current.pair), detail(report,current.pair.a), detail(report,current.pair.b), position(current.pair)].join("\n").slice(0, 10000),
        viewpoint: pairViewpoint(report.models, current.pair),
        labels: ["NNI-IFC", [current.pair.a, current.pair.b].map(s => report.models[s.model]!.discipline).sort().join("-")],
      }}
      onClose={() => setCreating(null)}
      onCreated={() => { setCreating(null); reload(); }}
    />}
  </>;
}
