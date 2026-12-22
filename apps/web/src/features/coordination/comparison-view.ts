import type { VersionCompareDto } from "@sitekeep/shared";

export type ComparisonMode = "before" | "overlay" | "after";

/** Keep the same scene and camera while switching revisions. */
export function switchComparison(query: URLSearchParams, mode: ComparisonMode, ghost = true) {
  const [from, to] = (query.get("cmp") ?? "").split(",");
  if (!from || !to || from === to) return query;
  const ids = new Set((query.get("v") ?? "").split(",").filter(Boolean));
  ids.add(to);
  if (ghost || mode !== "overlay") {
    ids.add(from);
    query.set("ghost", "1");
  } else {
    ids.delete(from);
    query.delete("ghost");
  }
  query.set("v", [...ids].join(","));
  if (mode === "overlay") query.delete("compareView");
  else query.set("compareView", mode);
  query.delete("focusChange");
  query.delete("changeKind");
  return query;
}

/** Never select an unrelated element from a federated model or a stale report link. */
export function comparisonTarget(
  result: Pick<VersionCompareDto, "added" | "removed" | "changed">,
  mode: ComparisonMode,
  guid: string,
  kind: string | null,
) {
  if (kind !== "added" && kind !== "changed" && kind !== "removed") return null;
  if (!result[kind].includes(guid)) return null;
  return kind === "removed" || (kind === "changed" && mode === "before") ? "before" : "after";
}

/** Suppress the other revision without losing manually hidden items when it's restored. */
export async function showOnlyRevision(other: {
  object: { visible: boolean };
  getItemsByVisibility(visible: boolean): Promise<number[]>;
  setVisible(items: number[], visible: boolean): Promise<void>;
}) {
  const wasVisible = other.object.visible;
  const items = await other.getItemsByVisibility(true);
  if (items.length) await other.setVisible(items, false);
  // Keep the whole revision hidden even if a visibility tool resets its item flags.
  other.object.visible = false;
  return async () => {
    other.object.visible = wasVisible;
    if (items.length) await other.setVisible(items, true);
  };
}
