import { pairLimit, ifcPairKey, ifcRule, type IfcScanSummary, type IfcScanReport, type IssueDto, IFC_DISCIPLINES, type IfcDiscipline, type IfcScanModel, type IfcScanPair, type IssueViewpoint } from "@sitekeep/shared";

export function disciplineFor(name: string): IfcDiscipline {
  const parts = name.replace(/\.ifc$/i, "").toUpperCase().split(/[-_ .]+/);
  const role = parts.length >= 7 ? parts[5] : parts[0];
  const aliases = new Map<string, IfcDiscipline>([
    ["ARC", "A"], ["ARCH", "A"], ["KT", "A"], ["STR", "S"], ["KC", "S"], ["HVAC", "M"], ["ELEC", "E"],
  ]);
  return IFC_DISCIPLINES.find(d => d === role) ?? aliases.get(role ?? "") ?? "Other";
}

export function groupPairs(models: IfcScanModel[], pairs: IfcScanPair[]) {
  const groups = new Map<string, { disciplines: IfcDiscipline[]; indices: number[] }>();
  pairs.forEach(({ a, b }, i) => {
    const disciplines = [models[a.model]!.discipline, models[b.model]!.discipline]
      .sort((a, b) => IFC_DISCIPLINES.indexOf(a) - IFC_DISCIPLINES.indexOf(b));
    const key = disciplines.join("-");
    if (!groups.has(key)) groups.set(key, { disciplines, indices: [] });
    groups.get(key)!.indices.push(i);
  });
  return [...groups.values()];
}

export { pairViewpoint } from "@sitekeep/shared";

// Preserve which IFC owns each ID even when the order of the two models changes.
export function matchKey(view: IssueViewpoint) {
  return JSON.stringify(view.fileVersionIds.map((id, i) => [id, view.selection?.[i]]).sort());
}

export function compatibleScans(current: IfcScanSummary, history: IfcScanSummary[]) {
  const rule = ifcRule(current);
  return history.filter(r => r.id !== current.id && r.status === "done" && r.createdAt < current.createdAt && ifcRule(r) === rule)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function issueKey(view: IssueViewpoint, versionFiles: Map<string, string>) {
  if (view.selection?.length !== 2 || view.fileVersionIds.length !== 2) return null;
  const [a, b] = view.fileVersionIds.map(id => versionFiles.get(id));
  return a && b ? ifcPairKey(a, view.selection[0]!, b, view.selection[1]!) : null;
}

export type PairState = "baseline" | "added" | "persisting" | "resolved";

export function compareScans(current: IfcScanReport, previous: IfcScanReport | null) {
  const rows = (report: IfcScanReport) => report.pairs.map((pair, index) => ({
    report, pair, index, key: ifcPairKey(report.models[pair.a.model]!.fileId, pair.a.globalId,
      report.models[pair.b.model]!.fileId, pair.b.globalId),
  }));
  const before = previous ? rows(previous) : [];
  const now = rows(current);
  const existing = new Set(before.map(r => r.key));
  const present = new Set(now.map(r => r.key));
  return [
    ...now.map(r => ({ ...r, state: (!previous ? "baseline" : existing.has(r.key) ? "persisting" : "added") as PairState })),
    ...before.filter(r => !present.has(r.key)).map(r => ({ ...r, state: "resolved" as const })),
  ];
}

type Progress = { total: number; linked: number; closed: number; overdue: number };
export function summarizeRows(rows: { unit: string; discipline: string; issue?: Pick<IssueDto, "status" | "dueDate"> }[], today: string) {
  const byUnit = new Map<string, Progress>();
  const byDiscipline = new Map<string, Progress>();
  for (const { unit, discipline, issue } of rows) {
    function add(group: Map<string, Progress>, name: string) {
      const stats = group.get(name) ?? { total: 0, linked: 0, closed: 0, overdue: 0 };
      stats.total++;
      if (issue) {
        stats.linked++;
        if (issue.status === "closed") stats.closed++;
        else if (issue.dueDate && issue.dueDate < today) stats.overdue++;
      }
      group.set(name, stats);
    }
    add(byUnit, unit);
    add(byDiscipline, discipline);
  }
  return { byUnit, byDiscipline };
}

/** Count each element once per file and each pair once per participating design company. */
export function designQuality(
  report: Pick<IfcScanReport, "models" | "matrix" | "toleranceMm" | "pairs">,
  status: ReadonlyMap<number, string>,
) {
  const groups = new Map<string, { total: number; missing: boolean; affected: Set<string>; pending: Set<number> }>();
  report.models.forEach((m, i) => {
    if (!report.models.some((other, j) => i !== j && pairLimit(report, other.discipline, m.discipline) !== null)) return;
    const id = m.companyId ?? "";
    if (!groups.has(id)) groups.set(id, { total: 0, missing: false, affected: new Set(), pending: new Set() });
    const g = groups.get(id)!;
    if (!m.elementCount) g.missing = true;
    else g.total += m.elementCount;
  });
  report.pairs.forEach((pair, index) => {
    if ((status.get(index) ?? "open") !== "open") return;
    for (const side of [pair.a, pair.b]) {
      const model = report.models[side.model]!;
      const group = groups.get(model.companyId ?? "")!;
      group.pending.add(index);
      group.affected.add(model.fileId + "/" + side.globalId);
    }
  });
  return new Map([...groups].map(([id,g]) => [id, {
    total: g.missing ? null : g.total, pending: g.pending.size, affected: g.affected.size,
    percent: g.missing || !g.total ? null : Math.round(1000 * (g.total - g.affected.size) / g.total) / 10,
  }]));
}

/** Connected components, scoped to one discipline pair. Never join equal IDs from different files. */
export function clashGroups(models:IfcScanModel[],pairs:IfcScanPair[]) {
  const groups:{key:string;indices:number[];elements:number}[]=[];
  for (const {disciplines,indices} of groupPairs(models,pairs)) {
    const key=disciplines.join("/");
    const parent=new Map<string,string>();
    const id=(s:IfcScanPair["a"])=>models[s.model]!.fileId+"/"+s.globalId;
    function root(s:string) {
      let top=s;
      while (parent.has(top)) top=parent.get(top)!;
      while (s!==top) {
        const next=parent.get(s)!;
        parent.set(s,top);
        s=next;
      }
      return top;
    }
    for (const index of indices) {
      const pair=pairs[index]!;
      const a=root(id(pair.a)),b=root(id(pair.b));
      if (a!==b) parent.set(b,a);
    }
    const parts=new Map<string,{indices:number[];elements:Set<string>}>();
    for (const index of indices) {
      const pair=pairs[index]!;
      const part=root(id(pair.a));
      if (!parts.has(part)) parts.set(part,{indices:[],elements:new Set()});
      const group=parts.get(part)!;
      group.indices.push(index);
      group.elements.add(id(pair.a)).add(id(pair.b));
    }
    for (const part of parts.values()) groups.push({key,indices:part.indices,elements:part.elements.size});
  }
  return groups.sort((a,b)=>b.indices.length-a.indices.length || a.indices[0]!-b.indices[0]!);
}
