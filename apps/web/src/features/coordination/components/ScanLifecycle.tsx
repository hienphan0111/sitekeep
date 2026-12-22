import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { type MemberDto, type IfcScanReport, type IfcScanSummary, type IfcScanPair, type IssueDto } from "@sitekeep/shared";
import { useLoad, useProject } from "../../../app/context/project";
import { useLabel } from "../../../i18n";
import { api, formatDate } from "../../../shared/api/api";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { Report as Export } from "../../nni/ReportActions";
import { NewIssueDialog } from "./NewIssueDialog";
import { PairReview } from "./CenterActions";
import { pairLimit } from "@sitekeep/shared";
import { ClashRouting, VerifyClash } from "./ClashRouting";
import { clashGroups, designQuality, compatibleScans, compareScans, groupPairs, issueKey, pairViewpoint, summarizeRows, type PairState } from "../ifc-scan";

function versions(r: IfcScanSummary) {
  return r.models.map((m, i) => "[" + (i + 1) + "] " + m.fileName + " V" + m.version).join(" × ");
}

export function ScanLifecycle({ report, reloadReport }: { report: IfcScanReport; reloadReport(): void }) {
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
      reloadReport();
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
      <Comparison reloadReport={reloadReport} key={selected} report={report} base={selected} />}
  </>;
}

function Comparison({ report, base, reloadReport }: { report: IfcScanReport; base: string; reloadReport(): void }) {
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
  return <Dashboard report={report} people={data.members} previous={data.previous} issues={issues.data} reload={() => { issues.reload(); reloadReport(); }}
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
  people: MemberDto[];
  members: Map<string, string | null>;
};

function Dashboard({ report, previous, issues, files, units, people, members, reload }: Props) {
  const { t, i18n } = useTranslation("coordination");
  const label = useLabel();
  const project = useProject();
  const [filter, setFilter] = useState<PairState | "all">("all");
  const [discipline, setDiscipline] = useState("");
  const [unit, setUnit] = useState("");
  const [limit, setLimit] = useState(40);
  const [creating, setCreating] = useState<number | null>(null);
  const [review, setReview] = useState<number | null>(null);
  const [decisionFilter, setDecisionFilter] = useState("");
  const [checking,setChecking]=useState<string>();
  const [cluster,setCluster]=useState("");
  const clusters=useMemo(()=>clashGroups(report.models,report.pairs),[report.models,report.pairs]);
  const chosen=cluster ? new Set(clusters[Number(cluster)]?.indices) : null;
  const [showMinutes, setShowMinutes] = useState(false);
  const [date, setDate] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const [attendees, setAttendees] = useState("");
  const [conclusions, setConclusions] = useState("");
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
    const latest = new Map(report.decisions.map(d => [d.pairIndex, d]));
    return compareScans(report, previous).map((row, id) => {
      const issue = linked.get(row.key);
      const unit = (issue?.assigneeCompanyId ? units.get(issue.assigneeCompanyId) : members.get(issue?.assigneeUserId ?? "")) || t("scan.noUnit");
      const decision = row.state === "resolved" ? undefined : latest.get(row.index);
      const status: "resolved" | "open" | "accepted" | "excluded" = row.state === "resolved" ? "resolved" : decision?.status ?? "open";
      return { ...row, id, issue, unit, decision, status, discipline: names.get(row.report.id + row.index)! };
    });
  }, [report, previous, issues, files, units, members, t]);
  const today = new Date().toLocaleDateString("sv-SE");
  const stats = summarizeRows(rows, today);
  const states: PairState[] = previous ? ["added", "persisting", "resolved"] : ["baseline"];
  const totals = states.map(state => ({ state, n: rows.filter(r => r.state === state).length }));
  const quality = designQuality(report, new Map(report.decisions.map(d => [d.pairIndex, d.status])));
  const designers = [...quality].map(([id, q]) => ({ ...q, name: units.get(id) || t("scan.noUnit") }));
  const decisions = (["open", "accepted", "excluded"] as const).map(status => ({
    status, label: t(`scan.${status}`) + " · " + rows.filter(r => r.status === status).length,
  }));
  const filtered = rows.filter(r => (!chosen || (r.state!=="resolved" && chosen.has(r.index))) &&
    (!decisionFilter || r.status === decisionFilter) && (filter === "all" || r.state === filter) && (!discipline || discipline === r.discipline) && (!unit || unit === r.unit));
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
    [formatDate(report.createdAt), t(`scan.${report.type}`), t("scan.common", { mm: report.toleranceMm }),
      ...Object.entries(report.matrix ?? {}).map(([key, mm]) => key + " " + (mm === null ? t("scan.skip") : t("scan.threshold", { mm }))),
    ].join(" · "),
    t("scan.current") + " · " + versions(report),
    previous && t("scan.compare") + " · " + formatDate(previous.createdAt) + " · " + versions(previous),
    [...totals.map(s => t(`scan.${s.state}`) + " " + s.n), complete].join(" · "),
  ].filter(Boolean).join("\n");
  const minutesInfo = [
    t("scan.meetingDate") + " · " + (date ? new Date(date + "T00:00:00").toLocaleDateString(i18n.language) : "—"),
    t("scan.attendees") + " · " + (attendees.trim() || "—"),
    info,
    decisions.map(d => d.label).join(" / "),
    t("scan.percent") + " · " + designers.map(q => q.name + " " + (q.percent?.toLocaleString(i18n.language) ?? "—")).join(" / "),
    t("scan.conclusions") + " · " + (conclusions.trim() || "—"),
  ].join("\n");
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
      <button className="small" aria-expanded={showMinutes} onClick={() => setShowMinutes(!showMinutes)}>{t("scan.minutes")}</button>
      <span className="spacer" />
      <span className="muted small">{t("scan.allRows")}</span>
      <Export title={t("scan.report")} info={info} wide widths={[11, 10, 25, 15, 11, 10, 9, 9]}
        printRows={rows.map(({ state, discipline, pair, report: source, unit, issue, decision }) => [
          [t(`scan.${state}`), decision && t(`scan.${decision.status}`)].filter(Boolean).join(" · "), discipline,
          [pair.a, pair.b].map(s => "[" + (s.model + 1) + "] V" + source.models[s.model]!.version + " · " + name(s) + "\n" + s.globalId).join("\n"),
          measure(pair) + "\n" + position(pair), unit, issue ? issueLabel(issue) : t("scan.unlinked"),
          issue?.assigneeName ?? "—", issue?.dueDate ?? "—",
        ])}
        headers={[t("scan.status"), t("scan.discipline"), t("scan.pair"), t("scan.details"), t("scan.unit"), t("scan.issueState"), t("scan.owner"), t("scan.due")]}
        rows={rows.map(({ state, discipline, pair, report: source, unit, issue, decision }) => [
          [t(`scan.${state}`), decision && t(`scan.${decision.status}`)].filter(Boolean).join(" · "), discipline, [pair.a, pair.b].map(side => name(side) + " · " + detail(source,side)).join("\n"),
          measure(pair) + "\n" + position(pair), unit, issue ? issueLabel(issue) : t("scan.unlinked"),
          issue?.assigneeName ?? "", issue?.dueDate ?? "",
        ])} />
    </div>
    {showMinutes && <section className="card center-minutes">
      <h2>{t("scan.minutes")} · {t("scan.draft")}</h2>
      <p className="muted">{t("scan.minutesHint")}</p>
      <label>{t("scan.meetingDate")}<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>{t("scan.attendees")}<input maxLength={500} value={attendees} onChange={e => setAttendees(e.target.value)} /></label>
      <label>{t("scan.conclusions")}<textarea rows={3} maxLength={2000} value={conclusions} onChange={e => setConclusions(e.target.value)} /></label>
      <div className="row wrap">
        <Export title={t("scan.minutes") + " · " + t("scan.draft")} info={minutesInfo} compact wide widths={[13,23,24,16,13,11]}
          headers={[t("scan.discipline"), t("scan.pair"), t("scan.decision"), t("scan.issueState"), t("scan.owner"), t("scan.due")]}
          rows={rows.map(({ state, discipline, pair, report: source, unit, issue, decision, status, index }) => [
            "#" + (index + 1) + " · " + discipline + "\n" + t(`scan.${state}`),
            [pair.a, pair.b].map(s => "[" + (s.model + 1) + "] V" + source.models[s.model]!.version + " · " + name(s) + "\n" + s.globalId).join("\n") + "\n" + measure(pair),
            [t(`scan.${status}`), decision?.reason, decision?.author, decision && formatDate(decision.createdAt)].filter(Boolean).join("\n"),
            issue ? issueLabel(issue) : t("scan.unlinked"), [unit, issue?.assigneeName].filter(Boolean).join("\n"), issue?.dueDate ?? "—",
          ])} />
      </div>
    </section>}
    <div className="scan-metrics">
      {totals.map(({ state, n }) => <button key={state} data-state={state} aria-pressed={filter === state}
        onClick={() => { setFilter(filter === state ? "all" : state); setLimit(40); }}><span>{t(`scan.${state}`)}</span><b>{n}</b></button>)}
      <div className="card"><span>{complete}</span><progress aria-label={complete} value={closed} max={linked.length || 1} /></div>
    </div>
    {previous && <p className="muted small">{t("scan.note")} {t("scan.unchanged")}</p>}
    <section className="card center-quality">
      <h2>{t("scan.quality")}</h2>
      <p className="muted small">{t("scan.qualityHint")}</p>
      <div className="scan-grid-wrap">
        <table>
          <thead><tr>{(["designer", "elements", "affected", "open", "percent"] as const).map(k => <th key={k}>{t(`scan.${k}`)}</th>)}</tr></thead>
          <tbody>{designers.map((q, i) => <tr key={i}>
            <td>{q.name}</td><td>{q.total ?? "—"}</td><td>{q.affected}</td><td>{q.pending}</td>
            <td>{q.percent === null ? "—" : <><progress aria-label={q.name} max={100} value={q.percent} /> {q.percent.toLocaleString(i18n.language)}%</>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    {rows.length > 0 && <div className="scan-breakdowns">{breakdown("discipline")}{breakdown("unit")}</div>}
    <div className="row wrap scan-tools">
      <label>{t("scan.decision")} <select className="decision-filter" value={decisionFilter}
        onChange={e => { setDecisionFilter(e.target.value); setLimit(40); }}>
        <option value="">{t("scan.all")}</option>
        {decisions.map(d => <option key={d.status} value={d.status}>{d.label}</option>)}
      </select></label>
      {!!clusters.length && <label className="route-cluster">{t("routing.group")} <select value={cluster}
        onChange={e=>{setCluster(e.target.value);setLimit(40);}}>
        <option value="">{t("scan.all")}</option>
        {clusters.map((g,i)=><option key={i} value={i}>{t("routing.cluster",{n:i+1,key:g.key,pairs:g.indices.length,parts:g.elements})}</option>)}
      </select></label>}
      <strong>{t("scan.details")} · {filtered.length} / {rows.length}</strong>
      {(filter !== "all" || unit || discipline || decisionFilter || cluster) && <button className="small" onClick={() => {
        setCluster(""); setDecisionFilter(""); setFilter("all"); setUnit(""); setDiscipline(""); setLimit(40);
      }}>{t("scan.all")}</button>}
    </div>
    <ClashRouting report={report} people={people} reload={reload}
      indices={filtered.filter(r=>r.status==="open" && !r.issue).map(r=>r.index)}/>
    {checking && <VerifyClash id={checking} close={()=>setChecking(undefined)}/>}
    {!filtered.length && <p>{t(rows.length ? "scan.noMatch" : "scan.none")}</p>}
    {filtered.slice(0, limit).map(({ id, index, state, report: source, pair, issue, decision, status }) => {
      const view = pairViewpoint(source.models, pair);
      const params = new URLSearchParams({ v: view.fileVersionIds.join(","), scan: source.id, pair: String(index) });
      return <article className="card scan-pair" key={id} data-state={state}>
        <div><strong>#{index + 1} · {t(`scan.${state}`)}</strong>
          <span className={"badge " + (pair.distance < 0 ? "danger" : "warn")}>{measure(pair)}</span>
          {state !== "resolved" && <span className={status === "open" ? "badge warn" : "badge info"}>{t(`scan.${status}`)}</span>}
          <small>{t("scan.effective")} · {pairLimit(source, source.models[pair.a.model]!.discipline, source.models[pair.b.model]!.discipline)}</small>
          <small>{position(pair)}</small></div>
        <div>{[pair.a, pair.b].map(side => <div key={side.model} className="scan-side">
          <strong>{name(side)}</strong><small>{detail(source, side)}</small>
        </div>)}
          {decision && <small>{decision.author} · {decision.reason}</small>}
        </div>
        <div className="row wrap">
          {state !== "resolved" && <button className="pair-review" onClick={() => setReview(index)}>{t("scan.review")}</button>}
          <Link className="btn" to={`/projects/${project.id}/viewer?${params}`}>{t(state === "resolved" ? "scan.reference" : "scan.open3d")}</Link>
          {issue && <button className="verify-clash" onClick={()=>setChecking(issue.id)}>{t("routing.check")}</button>}
          {issue ? <Link className="btn" to={`/projects/${project.id}/issues/${issue.id}`}>{issueLabel(issue)} {issue.assigneeName}</Link>
            : status === "open" && <button className="primary" onClick={() => setCreating(id)}>{t("scan.issue")}</button>}
        </div>
      </article>;
    })}
    {filtered.length > limit && <button onClick={() => setLimit(limit + 40)}>{t("scan.more")}</button>}
    {review !== null && <PairReview report={report} index={review} onClose={() => setReview(null)}
      onSaved={() => { setReview(null); reload(); }} />}
    {current && <NewIssueDialog
      initialTitle={`[IFC] ${name(current.pair.a)} × ${name(current.pair.b)}`.slice(0, 300)}
      scan={{
        description: [measure(current.pair), detail(report,current.pair.a), detail(report,current.pair.b), position(current.pair)].join("\n").slice(0, 10000),
        viewpoint: {...pairViewpoint(report.models, current.pair),ifcScanId:report.id},
        labels: ["NNI-IFC", [current.pair.a, current.pair.b].map(s => report.models[s.model]!.discipline).sort().join("-")],
      }}
      onClose={() => setCreating(null)}
      onCreated={() => { setCreating(null); reload(); }}
    />}
  </>;
}
