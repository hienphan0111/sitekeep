import type { IfcDiscipline } from "@sitekeep/shared";

/** Blank means unknown. Undefined denotes an invalid entry that must block submission. */
export function signedEstimate(raw: string, max: number): number | null | undefined {
  const value = raw.trim();
  if (!value) return null;
  if (!/^[+-]?\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && Math.abs(n) <= max ? n : undefined;
}

/** Apply a bulk selection atomically, including matches beyond the visible page. */
export function toggleFiltered(selected: string[], matches: string[], max: number) {
  const next = new Set(selected);
  const clear = matches.every(id => next.has(id));
  for (const id of matches) {
    if (clear) next.delete(id);
    else next.add(id);
    if (next.size > max) return null;
  }
  return [...next];
}

type Side = { discipline: IfcDiscipline } | null;
type Change = { guid: string; before: Side; after: Side };

export function affectedDisciplines(rows: readonly Change[], selected: string[]) {
  const ids = new Set(selected);
  const result = new Set<IfcDiscipline>();
  for (const row of rows) {
    if (!ids.has(row.guid)) continue;
    if (row.before) result.add(row.before.discipline);
    if (row.after) result.add(row.after.discipline);
  }
  return [...result];
}
