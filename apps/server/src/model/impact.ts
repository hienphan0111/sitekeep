import {
  IFC_DISCIPLINES,
  type IfcDiscipline,
  type ImpactSide,
  type ImpactSum,
  type ModelImpactDto,
  type ModelImpactRow,
  type ModelImpactTotal,
} from "@sitekeep/shared";
import { compareOf, type ComparePair } from "./compare.js";
import { elementChanges, PROP_GEOMETRY, PROP_PLACEMENT } from "./diff.js";
import type { ElementView, ModelIndex } from "./model-index.js";

// Keep these aliases consistent with the coordination screen's disciplineFor().
const aliases = new Map<string, IfcDiscipline>([
  ["ARC", "A"], ["ARCH", "A"], ["KT", "A"], ["STR", "S"], ["KC", "S"], ["HVAC", "M"], ["ELEC", "E"],
]);

function fileDiscipline(file: string): IfcDiscipline | undefined {
  const parts = file.replace(/\.ifc$/i, "").toUpperCase().split(/[-_ .]+/);
  if (parts.length < 7) return undefined;
  const token = parts[5]!;
  return IFC_DISCIPLINES.find(d => d.toUpperCase() === token) ?? aliases.get(token);
}

// A fallback for mixed models. Project naming conventions or the user's choice take priority.
function byClass(cls: string): IfcDiscipline {
  const name = cls.toUpperCase().replace(/^IFC/, "");
  if (/^(BEAM|COLUMN|SLAB|REINFORCING|FOOTING|PILE|MEMBER|TENDON|STRUCTURAL)/.test(name)) return "S";
  if (/^(WALL|CURTAINWALL|DOOR|WINDOW|ROOF|RAILING|COVERING|FURNISHING|STAIR|RAMP|FURNITURE)/.test(name)) return "A";
  if (/^(DUCT|AIRTERMINAL|AIRTOAIR|FAN|CHILLER|COIL|DAMPER|BOILER|HEATEXCHANGER)/.test(name)) return "M";
  if (/^(ELECTRIC|CABLE|LIGHT|SWITCHING|OUTLET|TRANSFORMER|JUNCTIONBOX)/.test(name)) return "E";
  if (/^(PIPE|SANITARY|VALVE|PUMP|WASTE|TANK)/.test(name)) return "P";
  if (/^(FLOW|DISTRIBUTION|ENERGYCONVERSION)/.test(name)) return "MEP";
  if (/^(CIVIL|ROAD|BRIDGE|PAVEMENT|KERB|RAILWAY|EARTHWORKS)/.test(name)) return "C";
  return "Other";
}

function measure(n: number | null | undefined): number | null {
  return n != null && Number.isFinite(n) && n >= 0 ? n : null;
}

function side(idx: ModelIndex, e: ElementView, discipline: IfcDiscipline | undefined, ambiguous: boolean): ImpactSide {
  const m = !ambiguous && idx.hasMeasures ? idx.measure(e.guid) : null;
  return {
    discipline: discipline ?? byClass(e.cls),
    storey: idx.detailed ? e.storey : null,
    volume: measure(m?.volume),
    area: measure(m?.area),
    length: measure(m?.length),
  };
}

function empty(): ImpactSum {
  return { count: 0, volume: 0, area: 0, length: 0, volumeCount: 0, areaCount: 0, lengthCount: 0 };
}

/** Include unchanged elements and account for floor or discipline transfers independently on each side. */
function accumulate(idx: ModelIndex, discipline: IfcDiscipline | undefined, excluded: Set<string>,
  totals: Map<string, ModelImpactTotal>, period: "before" | "after") {
  for (const guid of idx.guids) {
    if (excluded.has(guid)) continue;
    const s = side(idx, idx.element(guid)!, discipline, false);
    const key = JSON.stringify([s.discipline, s.storey]);
    let row = totals.get(key);
    if (!row) {
      row = { discipline: s.discipline, storey: s.storey, before: empty(), after: empty() };
      totals.set(key, row);
    }
    const sum = row[period];
    sum.count++;
    for (const k of ["volume", "area", "length"] as const) {
      if (s[k] !== null) {
        sum[k] += s[k];
        sum[`${k}Count`]++;
      }
    }
  }
}

export function modelImpact(p: ComparePair, discipline?: IfcDiscipline): ModelImpactDto {
  const { oldIdx, newIdx } = p;
  const compared = compareOf(p);
  const detailed = oldIdx.detailed && newIdx.detailed;
  const geometryAvailable = oldIdx.hasGeometry && newIdx.hasGeometry;
  const excluded = new Set<string>();
  for (const idx of [oldIdx, newIdx]) {
    for (const guid of idx.file.ambiguousGuids ?? []) excluded.add(guid);
    for (const guid of idx.guids) {
      if (!/^[0-3][0-9A-Za-z_$]{21}$/.test(guid) || /^0+$/.test(guid)) excluded.add(guid);
    }
  }
  const oldRole = discipline ?? fileDiscipline(compared.from.fileName);
  const newRole = discipline ?? fileDiscipline(compared.to.fileName);
  const totals = new Map<string, ModelImpactTotal>();
  accumulate(oldIdx, oldRole, excluded, totals, "before");
  accumulate(newIdx, newRole, excluded, totals, "after");

  const rows: ModelImpactRow[] = [];
  for (const kind of ["added", "changed", "removed"] as const) {
    for (const guid of compared[kind]) {
      const a = kind === "added" ? null : oldIdx.element(guid);
      const b = kind === "removed" ? null : newIdx.element(guid);
      const ambiguous = excluded.has(guid);
      const before = a && side(oldIdx, a, oldRole, ambiguous);
      const after = b && side(newIdx, b, newRole, ambiguous);
      const { discipline, storey } = (after ?? before)!;
      const e = (b ?? a)!;
      const changes = kind === "changed" && !ambiguous
        ? [...(compared.changes?.[guid] ?? elementChanges(oldIdx, newIdx, guid))] : [];
      const geometry = geometryAvailable && changes.some(c => c.prop === PROP_GEOMETRY);
      // elementChanges emits placement only on otherwise unchanged elements. Keep mixed moves too.
      const placement = !ambiguous && detailed && !!a && !!b && a.placementHash != null && b.placementHash != null
        && a.placementHash !== b.placementHash;
      if (placement && !changes.some(c => c.prop === PROP_PLACEMENT)) {
        changes.push({ prop: PROP_PLACEMENT, from: null, to: null });
      }
      const properties = changes.some(c => c.prop !== PROP_PLACEMENT && c.prop !== PROP_GEOMETRY);
      rows.push({
        guid, kind, name: e.name, ifcClass: e.cls, storey, discipline, geometry, placement, properties,
        ambiguous, before, after, changes,
      });
    }
  }
  return {
    from: compared.from, to: compared.to, rows, unchanged: compared.unchanged,
    geometryAvailable, detailed, excludedIds: excluded.size,
    totals: [...totals.values()].sort((a, b) => a.discipline.localeCompare(b.discipline)
      || (a.storey ?? "").localeCompare(b.storey ?? "", "vi", { numeric: true })),
  };
}
