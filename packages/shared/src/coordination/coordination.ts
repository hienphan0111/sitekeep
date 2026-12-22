/** Model coordination (Sprint E): model sets, clash tests and IDS checks. */
import type { IssueViewpoint, IssuePriority, IssueStatus, ViewpointMeasurement, ViewpointSections } from "../core/types.js";

/** One file of a model set: the latest version (versionId null) or a pinned version. */
export interface ModelSetItem {
  fileId: string;
  versionId: string | null;
}

/** Visibility / colour rule of a saved view, applied by IFC class. */
export interface ViewRule {
  /** IFC classes, e.g. ["IfcWall", "IfcSlab"] (case-insensitive). Empty = every element. */
  classes: string[];
  /** Limit to these files of the set (empty = all). */
  fileIds?: string[];
  action: "hide" | "color" | "isolate";
  /** "#rrggbb" for action "color". */
  color?: string;
  /** 0..1, for action "color". */
  opacity?: number;
}

export interface ModelSetViewState {
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    projection: "perspective" | "orthographic";
  };
  /** Files of the set that are switched off in this view. */
  hiddenFileIds: string[];
  rules: ViewRule[];
  /** Section planes and box of the view (missing in older views). */
  sections?: ViewpointSections;
  /** Measurements of the view (missing in older views). */
  measurements?: ViewpointMeasurement[];
}

export interface ModelSetViewDto {
  id: string;
  modelSetId: string;
  name: string;
  state: ModelSetViewState;
  createdBy: string | null;
  createdByName?: string;
  createdAt: string;
}

export interface ModelSetItemDto extends ModelSetItem {
  fileName: string | null;
  folderPath: string | null;
  /** The version the item resolves to now (null when the file is gone or not visible). */
  resolvedVersionId: string | null;
  resolvedVersion: number | null;
  derivativeStatus: string | null;
  /** True when the caller cannot see the file (name and version are hidden). */
  hidden?: boolean;
  missing?: boolean;
  /** Why the viewer cannot show the model (null when it can): format = no viewer for the format, none/pending/processing/failed = derivative state. */
  noPreview?: ModelNoPreviewReason | null;
  /** The model comes from a bound folder, not from the set's own list. */
  viaFolder?: boolean;
}

export type ModelNoPreviewReason = "format" | "none" | "pending" | "processing" | "failed";

export interface ModelSetDto {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  items: ModelSetItemDto[];
  /** Folders whose models are added to the set automatically (latest version). */
  folderIds: string[];
  views: ModelSetViewDto[];
  createdBy: string | null;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
}

/** Which elements take part on one side of a clash test. */
export interface ClashSelection {
  /** Files of the model set (empty = every file of the set). */
  fileIds: string[];
  /** IFC classes (case-insensitive, "IfcWall" also matches IfcWallStandardCase). Empty = every building element. */
  classes: string[];
  /** Optional property filter: the element (or its type) has the property; with value, the value must match. */
  property?: { pset: string; name: string; value?: string | null } | null;
}

export type ClashType = "hard" | "clearance";

export type ClashGroupBy = "elementA" | "storey" | "classPair" | "system";

export type ClashStatus = "new" | "active" | "resolved" | "approved";

export type ClashRunStatus = "queued" | "running" | "done" | "failed";

export const CLASH_GROUP_BY_LABELS_TR: Record<ClashGroupBy, string> = {
  elementA: "A Elemanına Göre",
  storey: "Kata Göre",
  classPair: "Sınıf Çiftine Göre",
  system: "Sisteme Göre",
};

export interface ClashRunStats {
  elementsA: number;
  elementsB: number;
  triangles: number;
  candidatePairs: number;
  clashes: number;
  new: number;
  active: number;
  resolved: number;
  durationMs: number;
  /** Per phase timings (ms): geometry, broad, narrow. */
  timings?: Record<string, number>;
  warnings?: string[];
}

export interface ClashRunDto {
  id: string;
  testId: string;
  status: ClashRunStatus;
  error: string | null;
  stats: ClashRunStats | null;
  versions: { fileId: string; versionId: string; version: number; fileName: string }[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ClashTestDto {
  id: string;
  projectId: string;
  modelSetId: string;
  modelSetName?: string;
  name: string;
  selectionA: ClashSelection;
  selectionB: ClashSelection;
  type: ClashType;
  /** Hard: penetrations up to this depth are ignored. Clearance: minimum required distance. */
  toleranceMm: number;
  groupBy: ClashGroupBy;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lastRun: ClashRunDto | null;
  counts: Record<ClashStatus, number>;
  canManage: boolean;
}

export interface ClashElementDto {
  fileId: string;
  versionId: string;
  globalId: string;
  ifcClass: string;
  name: string | null;
  storey: string | null;
  system: string | null;
}

export interface ClashDto {
  /** Stable id: hash of the test and the (file, GlobalId) pair, the same on every run. */
  id: string;
  testId: string;
  groupId: string | null;
  a: ClashElementDto;
  b: ClashElementDto;
  /** IFC world coordinates (metres, Z up). */
  point: [number, number, number];
  /** Metres. Negative = penetration depth estimate (hard clash), positive = clearance distance. */
  distance: number;
  status: ClashStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
}

export interface ClashGroupDto {
  id: string;
  testId: string;
  key: string;
  title: string;
  assignedCompanyId: string | null;
  assignedCompanyName?: string | null;
  issueId: string | null;
  issueNumber?: number | null;
  counts: Record<ClashStatus, number>;
  /** Clash ids in the group (all statuses). */
  clashIds: string[];
}

export interface ClashResultsDto {
  test: ClashTestDto;
  groups: ClashGroupDto[];
  clashes: ClashDto[];
  /** "IfcWall × IfcDuctSegment" → counts by status. */
  byClassPair: { pair: string; counts: Record<ClashStatus, number> }[];
}

export interface ClashSummaryDto {
  stats: Record<string, unknown>;
  summary: string;
  source: "ai" | "deterministic";
  model?: string;
  aiError?: string;
}

/** IDS check (information delivery specification) of one IFC version. */
export type IdsReportStatus = "queued" | "running" | "done" | "failed";

export interface IdsFailure {
  globalId: string;
  ifcClass: string;
  name: string | null;
  reasons: string[];
}

export interface IdsSpecResult {
  name: string;
  description: string | null;
  ifcVersions: string[];
  status: "pass" | "fail" | "skipped";
  applicable: number;
  passed: number;
  failed: number;
  /** Requirement texts, for the report. */
  requirements: string[];
  /** Facets of the subset this checker does not evaluate (reported, not silently passed). */
  unsupported: string[];
  failures: IdsFailure[];
  /** True when failures were cut to the report limit. */
  truncated?: boolean;
  note?: string;
}

export interface IdsReportDto {
  id: string;
  projectId: string;
  idsVersionId: string;
  ifcVersionId: string;
  idsFileName: string | null;
  ifcFileName: string | null;
  ifcVersion: number | null;
  status: IdsReportStatus;
  error: string | null;
  title: string | null;
  specs: IdsSpecResult[];
  totals: { specs: number; passed: number; failed: number; skipped: number; elementsChecked: number } | null;
  createdBy: string | null;
  createdByName?: string;
  createdAt: string;
  finishedAt: string | null;
}

// NNI-CDE federated scans. Indices on each side refer to the immutable models array.
export const IFC_DISCIPLINES = ["A", "S", "MEP", "M", "E", "P", "C", "Other"] as const;
export type IfcDiscipline = (typeof IFC_DISCIPLINES)[number];
export interface IfcScanInput {
  models: { versionId: string; discipline: IfcDiscipline; companyId?: string }[];
  /** Millimetres per discipline pair. Missing uses the default, null disables the pair. */
  matrix?: Record<string, number | null>;
  type: ClashType;
  toleranceMm: number;
}
export type IfcScanModel = IfcScanInput["models"][number] & { elementCount?: number; fileId: string; fileName: string; version: number };
export type IfcScanElement = Omit<ClashElementDto, "fileId" | "versionId"> & { model: number };
export interface IfcScanPair {
  a: IfcScanElement;
  b: IfcScanElement;
  point: [number, number, number];
  distance: number;
}
export interface IfcScanSummary extends IfcScanInput {
  watching: boolean;
  autoSourceId: string | null;
  id: string;
  createdAt: string;
  models: IfcScanModel[];
  status: ClashRunStatus;
  count: number;
  error: string | null;
}
export interface IfcDecision {
  pairIndex: number;
  revision: number;
  status: "accepted" | "excluded" | "open";
  reason: string;
  author: string | null;
  createdAt: string;
}
export function pairViewpoint(models: IfcScanModel[], { a, b, point: [x, y, z] }: IfcScanPair): IssueViewpoint {
  const selection = [a.globalId, b.globalId];
  return {
    camera: { position: [x + 3, z + 2, -y + 3], target: [x, z, -y], projection: "perspective", fov: 45 },
    sceneOffset: [0, 0, 0],
    fileVersionIds: [models[a.model]!.versionId, models[b.model]!.versionId],
    selection, visibility: { defaultVisible: false, exceptions: [...new Set(selection)] },
    coloring: a.globalId === b.globalId ? undefined : [
      { color: "DB4848", guids: [a.globalId] }, { color: "1683C8", guids: [b.globalId] },
    ],
  };
}

export type IfcRoute = { discipline: IfcDiscipline; assigneeUserId: string; priority: IssuePriority; days: number };
export type IfcCheck = {state:"unknown"|"pending"|"clear"|"present"; type?:ClashType; toleranceMm?:number;
  models?: {fileName:string;version:number;globalId:string}[]; distanceMm?:number; scanId?:string};
export interface IfcScanReport extends IfcScanSummary {
  routing?: Record<string,IfcRoute>;
  dispatch?: {created:number; skipped:number; failed:boolean} | null;
  current?: boolean;
  decisions: IfcDecision[];
  canWatch: boolean;
  pairs: IfcScanPair[];
}

/** Scan comparisons require the same files, method and tolerance, independent of upload order. */
export function ifcRule(r: Pick<IfcScanSummary, "type" | "toleranceMm" | "models" | "matrix">) {
  const models = [...r.models].sort((a, b) => a.fileId.localeCompare(b.fileId));
  const limits = models.flatMap((a, i) => models.slice(i + 1).map(b => pairLimit(r, a.discipline, b.discipline)));
  // Preserve watch keys created before per-discipline thresholds were available.
  const key = [r.type, r.toleranceMm, r.models.map(m => m.fileId).sort()];
  return JSON.stringify(limits.every(n => n === r.toleranceMm) ? key : [...key, limits]);
}

/** GlobalIds may recur in other files. Keep each paired with its source file across revisions. */
export function ifcPairKey(fileA: string, guidA: string, fileB: string, guidB: string) {
  return JSON.stringify([[fileA, guidA], [fileB, guidB]].sort(([a], [b]) => a! < b! ? -1 : a! > b! ? 1 : 0));
}

export function disciplinePair(a: IfcDiscipline, b: IfcDiscipline) {
  return IFC_DISCIPLINES.indexOf(a) <= IFC_DISCIPLINES.indexOf(b) ? a + "/" + b : b + "/" + a;
}
export function pairLimit(scan: Pick<IfcScanInput, "matrix" | "toleranceMm">, a: IfcDiscipline, b: IfcDiscipline) {
  const value = scan.matrix?.[disciplinePair(a, b)];
  return value === undefined ? scan.toleranceMm : value;
}

/** BEP checks use model-space metres and counterclockwise degrees from local X. */
export interface QualityRules {
  requirements: string[];
  classification: boolean;
  grids: string[];
  elevations: number[];
  origin: number[] | null;
  angle: number | null;
  toleranceMm: number;
  minimum: number;
}
export const qualityCodes = ["naming","identity","property","classification","duplicate","frame","level","grid"] as const;
export type QualityCode = typeof qualityCodes[number];
export interface QualityResult {
  elements: number;
  checks: Record<QualityCode, { total: number; failed: number }>;
  issues: { code: QualityCode; expressId: number; guid: string; kind: string; detail: string; peer?: string }[];
  frame: { origin: number[]; angle: number } | null;
  elevations: number[];
  grids: string[];
}
export interface ModelQuality extends QualityResult {
  versionId: string;
  fileName: string;
  version: number;
  score: number;
  standard: string | null;
  rules: QualityRules;
}

export type QualityFinding = QualityResult["issues"][number] & { key: string; locatable: boolean };
export type QualityAssignment = { assigneeUserId: string; priority: IssuePriority; days: number };
export interface QualityTracking {
  companyId: string | null;
  watching: boolean;
  assignment: QualityAssignment | null;
}
export interface QualityComparison {
  base: number;
  remaining: number;
  added: number;
  fixed: QualityFinding[];
  uncertain: QualityFinding[];
  incomplete: boolean;
}
export interface QualityRun extends ModelQuality {
  runId: string;
  fileId: string;
  current: boolean;
  issues: QualityFinding[];
  comparison: QualityComparison | null;
  links: Record<string, { id: string; number: number; status: IssueStatus; dueDate: string | null; assigneeUserId: string | null }>;
  tracking: QualityTracking;
  paused: boolean;
}
export interface QualityHistory {
  fileId: string;
  versionId: string;
  fileName: string;
  companyId: string | null;
  version: number;
  score: number;
  count: number;
  automatic: boolean;
  revision: number;
  base: number | null;
  added: number;
  remaining: number;
  fixed: number;
  uncertain: number;
  incomplete: boolean;
  createdAt: string;
  current: boolean;
}
