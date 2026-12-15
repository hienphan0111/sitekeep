/**
 * "Geometri %77 tam": how much of a converted model (Revit) is drawn with its own shape (IfcSummary.source.geometry,
 * server model/geometry.ts). Amber from 70 to 90 %, red below 70 %; from 90 % a quiet badge (or none in lists). The
 * tooltip says what "approximate" means and how to get the exact shape: the Autodesk tab (Autodesk Viewer module) or
 * an IFC exported from Revit. Versions converted before the count existed are counted when the drawer opens them.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { GEOMETRY_REASONS, geometryShare, type GeometryShare, type IfcSummary, type ModelGeometryDto, type ModelGeometryQuality } from "@sitekeep/shared";
import { get } from "../../../shared/api/client";
import { formatNumber } from "../../../shared/api/api";
import { webCapability } from "../../../sdk/capabilities";

const LEVEL_CLASS = { ok: "", warn: " warn", bad: " danger" } as const;

/** Reasons in a fixed order, unknown codes as "other". */
function reasonList(byReason: Record<string, number>, label: (key: string) => string): string {
  const known = GEOMETRY_REASONS as readonly string[];
  const parts = known.filter((r) => byReason[r]).map((r) => `${label(r)} ${formatNumber(byReason[r]!)}`);
  const other = Object.entries(byReason)
    .filter(([r]) => !known.includes(r))
    .reduce((n, [, c]) => n + c, 0);
  if (other) parts.push(`${label("other")} ${formatNumber(other)}`);
  return parts.join(", ");
}

/** What the badge's tooltip says; also the drawer's help text. */
type Texts = (key: string, o?: Record<string, unknown>) => string;

export function geometryExplanation(share: GeometryShare, t: Texts, autodesk: boolean): string {
  if (share.approximate === 0) return t("geometry.allExact");
  const reasons = reasonList(share.byReason, (r) => t(`geometry.reason.${r}`));
  const what = t("geometry.what", { count: share.approximate, approximate: formatNumber(share.approximate), share: 100 - share.percent, reasons });
  const how = t(autodesk ? "geometry.howAutodesk" : "geometry.howIfc");
  return `${what} ${how}`;
}

/** The badge itself. `list`: nothing from 90 % (model lists), else a quiet badge. */
export function ModelGeometryBadge({ summary, quality, list = false }: { summary: IfcSummary | null | undefined; quality?: ModelGeometryQuality | null; list?: boolean }) {
  const { t } = useTranslation("documents");
  const share = geometryShare(quality && summary?.source ? { ...summary, source: { ...summary.source, geometry: quality } } : summary);
  if (!share || (list && share.level === "ok")) return null;
  const autodesk = !!webCapability("autodeskViewer.tab");
  return (
    <span
      className={`badge geometry-badge${LEVEL_CLASS[share.level]}`}
      title={geometryExplanation(share, t as unknown as Texts, autodesk)}
      data-testid="geometry-badge"
      data-level={share.level}
    >
      {t("geometry.badge", { percent: share.percent })}
    </span>
  );
}

/**
 * The file drawer's line under "Converted from Revit …": the badge and, below 90 %, what it means with the way to the
 * exact shape. A version not counted yet is counted now (GET …/geometry keeps the count on the version).
 */
export function ModelGeometryNote({ projectId, versionId, summary }: { projectId: string; versionId: string; summary: IfcSummary }) {
  const { t } = useTranslation("documents");
  const [quality, setQuality] = useState<ModelGeometryQuality | null>(summary.source?.geometry ?? null);
  useEffect(() => {
    setQuality(summary.source?.geometry ?? null);
    if (!summary.source || summary.source.geometry) return;
    let alive = true;
    get<ModelGeometryDto>(`/projects/${projectId}/versions/${versionId}/geometry`).then(
      (r) => alive && r.quality && setQuality(r.quality),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [projectId, versionId, summary]);
  const share = geometryShare(quality && summary.source ? { ...summary, source: { ...summary.source, geometry: quality } } : null);
  if (!share) return null;
  const autodesk = !!webCapability("autodeskViewer.tab");
  return (
    <div className="small geometry-note" data-testid="geometry-note">
      <ModelGeometryBadge summary={summary} quality={quality} />
      {share.level !== "ok" && (
        <p className="muted" style={{ margin: "4px 0 0" }}>
          {geometryExplanation(share, t as unknown as Texts, autodesk)}{" "}
          {autodesk && (
            <Link to={`/projects/${projectId}/viewer?motor=autodesk`} data-testid="geometry-autodesk">
              {t("geometry.openAutodesk")}
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
