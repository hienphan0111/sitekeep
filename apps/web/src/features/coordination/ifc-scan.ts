import { IFC_DISCIPLINES, type IfcDiscipline, type IfcScanModel, type IfcScanPair, type IssueViewpoint } from "@sitekeep/shared";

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

// Preserve which IFC owns each ID even when the order of the two models changes.
export function matchKey(view: IssueViewpoint) {
  return JSON.stringify(view.fileVersionIds.map((id, i) => [id, view.selection?.[i]]).sort());
}
