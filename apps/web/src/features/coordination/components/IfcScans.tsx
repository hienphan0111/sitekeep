import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { IFC_DISCIPLINES, type IfcScanInput, type IfcScanSummary, type IfcDiscipline } from "@sitekeep/shared";
import { api, formatDate } from "../../../shared/api/api";
import { useLoad, useProject } from "../../../app/context/project";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";
import { DisciplineMatrix, matrixFor } from "./DisciplineMatrix";
import { ScanLifecycle } from "./ScanLifecycle";
import { disciplineFor } from "../ifc-scan";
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
  const companies = useLoad(() => api.projectCompanies(project.id), [project.id]);
  const [input, setInput] = useState<Record<string, string | null>>({});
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
  const { matrix, enabled } = matrixFor(models, input);
  const ready = chosen.every(Boolean);
  const matrixOk = enabled && Object.values(matrix).every(v => v === null || (v >= 0 && v <= 10000 && (type === "hard" || v > 0)));
  const valid = ready && matrixOk && new Set(chosen).size === models.length &&
    mm !== "" && Number(mm) >= 0 && Number(mm) <= 10000 && (type === "hard" || Number(mm) > 0);
  async function run() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const row = await api.runIfcScan(project.id, { models, type, matrix, toleranceMm: Number(mm) });
      navigate(path + "/" + row.id);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <>
    <section className="card scan-form">
      <h2>{t("scan.center")} · {t("scan.title")}</h2>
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
          <label>{t("scan.designer")} {i + 1}
            <select disabled={!m.versionId} value={m.companyId ?? ""} onChange={e => update({ ...m, companyId: e.target.value || undefined })}>
              <option value="">{t("scan.noUnit")}</option>
              {companies.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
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
      {ready && <DisciplineMatrix models={models} input={input} change={setInput} common={mm} />}
      {ready && !matrixOk && <p role="alert" className="error">{t("scan.invalid")}</p>}
      {companies.error && <p className="error">{companies.error}</p>}
      {(error || files.error) && <p className="error" role="alert">{error || files.error}</p>}
    </section>
    <h2>{t("scan.history")}</h2>
    {history.error && <p className="error">{history.error}</p>}
    {history.data?.length === 0 && <p className="muted">{t("scan.noHistory")}</p>}
    {history.data?.map(r => <Link className="card scan-history" key={r.id} to={path + "/" + r.id}>
      <span>{r.watching && <span className="badge ok">{t("scan.tracked")}</span>} {r.autoSourceId && <span className="badge info">{t("scan.automatic")}</span>} <strong>{t(`scan.${r.type}`)} · {t("scan.threshold", { mm: r.toleranceMm })}</strong> · {formatDate(r.createdAt)}
        {Object.keys(r.matrix ?? {}).length > 0 && <small>{t("scan.matrix")}</small>}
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
        <h2>{t("scan.results")} · {t(`scan.${row.type}`)} · {t("scan.common", { mm: row.toleranceMm })}</h2>
        <div className="muted small">{formatDate(row.createdAt)}</div>
        {Object.entries(row.matrix ?? {}).map(([key, mm]) => <span key={key} className="badge info">
          {key} · {mm === null ? t("scan.skip") : t("scan.threshold", { mm })}
        </span>)}
        {row.models.map(m => <div className="scan-source" key={m.versionId}><strong>{t(`scan.${m.discipline}`)}</strong> {m.fileName} · V{m.version}</div>)}
      </div>
      {pending(row) && <p role="status">{t("scan.working")}</p>}
      {row.error && <p className="error" role="alert">{row.error}</p>}
      {row.status === "done" && <ScanLifecycle key={row.id} report={row} reloadReport={report.reload} />}
    </>}
  </>;
}
