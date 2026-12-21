import type { ReviewSummaryDto } from "@sitekeep/shared";

export const kinds = ["RFI", "MA", "MS", "IR"] as const; // ui-terms-ok: stable document type codes in NNI workflow names
export const states = ["wip", "shared", "published", "archived"] as const;
type Flag = Pick<ReviewSummaryDto, "status" | "overdue" | "myTurn">;
type Entry = Flag & Pick<ReviewSummaryDto, "templateName" | "name" | "code" | "number">;

export function dossierType(name: string) {
  return kinds.find(code => name.startsWith("[" + code + "]")) ?? "";
}

export function summarize(rows: readonly Flag[]) {
  const counts = { running: 0, overdue: 0, mine: 0, completed: 0, cancelled: 0 };
  for (const row of rows) {
    counts[row.status]++;
    if (row.status === "running") {
      if (row.overdue) counts.overdue++;
      if (row.myTurn) counts.mine++;
    }
  }
  return counts;
}

const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

export function matches(row: Entry, kind: string, filter: string, query: string) {
  if (kind && dossierType(row.templateName) !== kind) return false;
  if (filter === "overdue" || filter === "mine") {
    if (row.status !== "running" || !(filter === "mine" ? row.myTurn : row.overdue)) return false;
  } else if (filter && row.status !== filter) return false;
  return normalize([row.name, row.code, row.number, row.templateName].join(" ")).includes(normalize(query.trim()));
}
