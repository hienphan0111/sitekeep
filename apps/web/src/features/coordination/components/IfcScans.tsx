import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { IFC_DISCIPLINES, type IfcScanInput, type IfcScanReport, type IfcScanSummary, type IfcScanPair, type IfcDiscipline } from "@sitekeep/shared";
import { api, formatDate } from "../../../shared/api/api";
import { useLoad, useProject } from "../../../app/context/project";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { NewIssueDialog } from "./NewIssueDialog";
import { disciplineFor, groupPairs, matchKey, pairViewpoint } from "../ifc-scan";
import "./ifc-scans.css";

const empty = { versionId: "", discipline: "Other" as IfcDiscipline };
const pending = (r: IfcScanSummary) => r.status === "queued" || r.status === "running";

function usePoll(busy: boolean, reload: () => void) {
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(reload, 2500);
    return () => clearInterval(timer);
  }, [busy]);
}

export function IfcScans({ id }: { id?: string }) {
  return <div className="ifc-scans">{id ? <Report id={id} /> : <ScanForm />}</div>;
}

function ScanForm() {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const navigate = useNavigate();
  const path = `/projects/${project.id}/coordination/scans`;
  const files = useLoad(() => api.modelVersions(project.id), [project.id]);
  const history = useLoad(() => api.ifcScans(project.id), [project.id]);
  const [models, setModels] = useState<IfcScanInput["models"]>([empty, empty]);
  const [type, setType] = useState<IfcScanInput["type"]>("hard");
  const [mm, setMm] = useState("0");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  usePoll(!!history.data?.some(pending), history.reload);
  const versions = (files.data ?? []).filter(m => /\.ifc$/i.test(m.fileName));
  const available = new Set(versions.map(m => m.fileId)).size;
  const chosen = models.map(m => versions.find(v => v.id === m.versionId)?.fileId);
  const valid = chosen.every(Boolean) && new Set(chosen).size === models.length &&
    mm !== "" && Number(mm) >= 0 && Number(mm) <= 10000 && (type === "hard" || Number(mm) > 0);
  async function run() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const row = await api.runIfcScan(project.id, { models, type, toleranceMm: Number(mm) });
      navigate(path + "/" + row.id);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <>
    <section className="card scan-form">
      <h2>{t("scan.title")}</h2>
      <p className="muted">{t("scan.intro")}</p>
      {files.data && available < 2 && <p role="status">{t("scan.noModels")}</p>}
      {models.map((m, i) => {
        const update = (value: typeof m) => setModels(models.map((old, n) => i === n ? value : old));
        return <div className="scan-line" key={i}>
          <label>{t("scan.model")} {i + 1}
            <select value={m.versionId} onChange={e => {
              const target = versions.find(v => v.id === e.target.value);
              update(target ? { versionId: target.id, discipline: disciplineFor(target.fileName) } : empty);
            }}>
              <option value="">{t("results.choose")}</option>
              {versions.filter(v => v.fileId === chosen[i] || !chosen.includes(v.fileId)).map(v =>
                <option key={v.id} value={v.id}>{v.fileName} · V{v.version} · {v.folderPath}</option>)}
            </select>
          </label>
          <label>{t("scan.discipline")} {i + 1}
            <select disabled={!m.versionId} value={m.discipline} onChange={e => update({ ...m, discipline: e.target.value as IfcDiscipline })}>
              {IFC_DISCIPLINES.map(d => <option value={d} key={d}>{t(`scan.${d}`)}</option>)}
            </select>
          </label>
          {models.length > 2 && <button aria-label={t("scan.remove") + " " + (i + 1)} onClick={() => setModels(models.filter((_, n) => n !== i))}>×</button>}
        </div>;
      })}
      {models.length < Math.min(available, 12) && <button className="small" onClick={() => setModels([...models, empty])}>+ {t("scan.add")}</button>}
      <div className="scan-options">
        <label>{t("scan.mode")}
          <select value={type} onChange={e => { setType(e.target.value as typeof type); setMm(e.target.value === "hard" ? "0" : "50"); }}>
            <option value="hard">{t("scan.hard")}</option><option value="clearance">{t("scan.clearance")}</option>
          </select>
        </label>
        <label>{t(type === "hard" ? "scan.ignore" : "scan.minimum")}
          <input type="number" min={0} max={10000} step="any" value={mm} onChange={e => setMm(e.target.value)} />
        </label>
        <button className="primary" disabled={!valid || busy} onClick={() => void run()}>{t("scan.run")}</button>
      </div>
      {(error || files.error) && <p className="error" role="alert">{error || files.error}</p>}
    </section>
    <h2>{t("scan.history")}</h2>
    {history.error && <p className="error">{history.error}</p>}
    {history.data?.length === 0 && <p className="muted">{t("scan.noHistory")}</p>}
    {history.data?.map(r => <Link className="card scan-history" key={r.id} to={path + "/" + r.id}>
      <span><strong>{t(`scan.${r.type}`)} · {t("scan.threshold", { mm: r.toleranceMm })}</strong> · {formatDate(r.createdAt)}
        <small>{r.models.map(m => m.fileName + " V" + m.version).join(" × ")}</small></span>
      <span className={"badge " + (r.status === "failed" ? "danger" : "info")}>{r.status === "done" ? t("scan.count", { n: r.count }) : t(`run.${r.status}`)}</span>
    </Link>)}
  </>;
}

function Report({ id }: { id: string }) {
  const { t } = useTranslation("coordination");
  const project = useProject();
  const report = useLoad(() => api.ifcScan(project.id, id), [project.id, id]);
  usePoll(!!report.data && pending(report.data) && !report.error, report.reload);
  const row = report.data;
  return <>
    <Link to={`/projects/${project.id}/coordination/scans`}>← {t("scan.back")}</Link>
    {report.error ? <p className="error" role="alert">{report.error}</p> : !row ? <LoadingIndicator /> : <>
      <div className="card scan-heading">
        <h2>{t("scan.results")} · {t(`scan.${row.type}`)} · {t("scan.threshold", { mm: row.toleranceMm })}</h2>
        <div className="muted small">{formatDate(row.createdAt)}</div>
        {row.models.map(m => <div className="scan-source" key={m.versionId}><strong>{t(`scan.${m.discipline}`)}</strong> {m.fileName} · V{m.version}</div>)}
      </div>
      {pending(row) && <p role="status">{t("scan.working")}</p>}
      {row.error && <p className="error" role="alert">{row.error}</p>}
      {row.status === "done" && (row.count ? <Pairs report={row} /> : <p role="status">{t("scan.none")}</p>)}
    </>}
  </>;
}

function Pairs({ report }: { report: IfcScanReport }) {
  const { t, i18n } = useTranslation("coordination");
  const project = useProject();
  const { models, pairs } = report;
  const groups = useMemo(() => groupPairs(models, pairs), [report]);
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(40);
  const [creating, setCreating] = useState<IfcScanPair | null>(null);
  const issues = useLoad(() => api.issues(project.id), [project.id]);
  const linked = useMemo(() => new Map((issues.data ?? []).flatMap(i =>
    i.labels?.includes("NNI-IFC") && i.viewpoint ? [[matchKey(i.viewpoint), i] as const] : [])), [issues.data]);
  function measure(pair: IfcScanPair) {
    const distance = (Math.abs(pair.distance) * 1000).toLocaleString(i18n.language, { maximumFractionDigits: 2 });
    return pair.distance === 0 ? t("scan.touch") : t(pair.distance < 0 ? "scan.depth" : "scan.gap", { distance });
  }
  function label(side: IfcScanPair["a"]) {
    return side.name || side.ifcClass;
  }
  function detail(side: IfcScanPair["a"]) {
    const model = models[side.model]!;
    return [model.fileName + " V" + model.version, side.ifcClass, side.storey, side.system, side.globalId].filter(Boolean).join(" · ");
  }
  const group = groups[active]!;
  return <>
    <h2>{t("scan.count", { n: pairs.length })}</h2>
    <div className="row wrap scan-groups" role="group" aria-label={t("scan.discipline")}>
      {groups.map((g, i) => <button key={i} aria-pressed={active === i} className={active === i ? "primary" : ""}
        onClick={() => { setActive(i); setLimit(40); }}>
        {g.disciplines.map(d => t(`scan.${d}`)).join(" × ")} · {g.indices.length}
      </button>)}
    </div>
    {issues.error && <p className="error">{issues.error}</p>}
    {group.indices.slice(0, limit).map(index => {
      const pair = pairs[index]!;
      const view = pairViewpoint(models, pair);
      const issue = linked.get(matchKey(view));
      const params = new URLSearchParams({ v: view.fileVersionIds.join(","), scan: report.id, pair: String(index) });
      return <article className="card scan-pair" key={index}>
        <div><strong>#{index + 1}</strong><span className={"badge " + (pair.distance < 0 ? "danger" : "warn")}>{measure(pair)}</span>
          <small>XYZ · {pair.point.map(n => n.toFixed(3)).join(" / ")} m</small></div>
        <div>{[pair.a, pair.b].map(side => <div key={side.model} className="scan-side">
          <strong>{label(side)}</strong><small>{detail(side)}</small>
        </div>)}</div>
        <div className="row wrap">
          <Link className="btn" to={`/projects/${project.id}/viewer?${params}`}>{t("scan.open3d")}</Link>
          {issue ? <Link className="btn" to={`/projects/${project.id}/issues/${issue.id}`}>#{issue.number} · {issue.assigneeName || issue.title}</Link>
            : <button className="primary" disabled={!issues.data || !!issues.error} onClick={() => setCreating(pair)}>{t("scan.issue")}</button>}
        </div>
      </article>;
    })}
    {group.indices.length > limit && <button onClick={() => setLimit(limit + 40)}>{t("scan.more")}</button>}
    {creating && <NewIssueDialog
      initialTitle={`[IFC] ${label(creating.a)} × ${label(creating.b)}`.slice(0, 300)}
      scan={{
        description: [measure(creating), detail(creating.a), detail(creating.b), "XYZ (m) " + creating.point.map(n => n.toFixed(3)).join(" / ")].join("\n").slice(0, 10000),
        viewpoint: pairViewpoint(models, creating), labels: ["NNI-IFC", group.disciplines.join("-")],
      }}
      onClose={() => setCreating(null)}
      onCreated={issue => { issues.setData(old => [issue, ...(old ?? [])]); setCreating(null); }}
    />}
  </>;
}
