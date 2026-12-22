import type { DesignTarget, DesignVerification } from "@sitekeep/shared";
import { diffIndexes, shapesOf, type ComparePair } from "../model/compare.js";
import type { ModelIndex } from "../model/model-index.js";

type Target = Pick<DesignTarget, "guid" | "kind">;
type Check = DesignVerification["results"][number];

function validId(guid: string): boolean {
  return /^[0-3][0-9A-Za-z_$]{21}$/.test(guid) && !/^0+$/.test(guid);
}

function ready(index: ModelIndex, source: ComparePair["a"]): boolean {
  const status = source.version.derivativeStatus;
  return (status === "ready" || status === "none") && index.size > 0 && index.detailed &&
    index.hasGeometry && Array.isArray(index.file.ambiguousGuids);
}

// Missing or unreadable property, shape and placement evidence must not pass as unchanged.
function readable(index: ModelIndex, guid: string): boolean {
  const f = index.file, element = f.elements[guid], detail = f.details?.[guid];
  if (!Array.isArray(element) || !element[0] || !element[2] ||
    !Array.isArray(detail) || !detail[4] || !index.shape(guid)) return false;
  const [, storey, type, material, , kv] = detail;
  if (storey !== -1 && !f.storeys?.[storey]) return false;
  if ([type, material].some(i => i !== -1 && index.val(i) == null)) return false;
  if (!Array.isArray(kv) || kv.length % 2) return false;
  for (let i = 0; i < kv.length; i += 2) {
    if (!index.key(kv[i]!) || index.val(kv[i + 1]!) == null) return false;
  }
  return true;
}

// The source summary counts even elements skipped by the index for missing or duplicate identifiers.
function complete(index: ModelIndex, source: ComparePair["a"]): boolean {
  return source.version.ifcSummary?.elementCount === index.size && !index.file.ambiguousGuids?.length &&
    index.guids.every(g => validId(g) && index.file.elements[g]?.[0] && index.file.elements[g]?.[2] && index.file.details?.[g]?.[4]);
}

// Use the same class, property hash and shape checks as the comparison page, limited to the chosen objects.
function modified(before: ModelIndex, after: ModelIndex, guid: string): boolean {
  const diff = diffIndexes({ [guid]: before.file.elements[guid]! }, { [guid]: after.file.elements[guid]! }, shapesOf(before, after));
  if (diff.changed.length) return true;
  const a = before.element(guid)!, b = after.element(guid)!;
  if (a.name !== b.name || a.storey !== b.storey || a.type !== b.type || a.material !== b.material ||
    a.placementHash !== b.placementHash || before.units?.length !== after.units?.length ||
    before.file.storeys?.[a.storeyIdx]?.elevation !== after.file.storeys?.[b.storeyIdx]?.elevation) return true;
  const oldProps = before.props(a), newProps = after.props(b);
  return oldProps.size !== newProps.size || [...oldProps].some(([key, value]) => newProps.get(key) !== value);
}

/** The approved version is the baseline. Unrelated changes never replace the selected targets. */
export function checkDesignTargets(pair: ComparePair, targets: ReadonlyArray<Target>): Check[] {
  const { oldIdx, newIdx, a, b } = pair;
  const oldProject = a.version.ifcSummary?.projectGuid, newProject = b.version.ifcSummary?.projectGuid;
  const comparable = !pair.upgrading && a.file.id === b.file.id && a.version.version < b.version.version &&
    (!oldProject || !newProject || oldProject === newProject) && !!oldIdx.units === !!newIdx.units &&
    ready(oldIdx, a) && ready(newIdx, b);
  const duplicates = new Set([oldIdx, newIdx].flatMap(i => Array.isArray(i.file.ambiguousGuids) ? i.file.ambiguousGuids : []));
  // A fully renumbered export can make every deletion appear to have been implemented.
  const reliableAbsence = comparable && targets.some(t => t.kind === "removed") &&
    complete(oldIdx, a) && complete(newIdx, b) &&
    oldIdx.guids.some(g => newIdx.has(g) && oldIdx.file.elements[g]![0] === newIdx.file.elements[g]![0] &&
      readable(oldIdx, g) && readable(newIdx, g));
  return targets.map(({ guid, kind }): Check => {
    const incomplete: Check = { guid, result: "uncertain", reason: "incomplete" };
    if (!validId(guid) || duplicates.has(guid)) return { guid, result: "uncertain", reason: "ambiguous" };
    if (!comparable) return incomplete;
    if (kind === "removed") {
      if (oldIdx.has(guid)) return incomplete;
      if (newIdx.has(guid)) return { guid, result: "different", reason: "returned" };
      return reliableAbsence ? { guid, result: "matched", reason: "removed" } : incomplete;
    }
    if (!oldIdx.has(guid) || !newIdx.has(guid)) return { guid, result: "uncertain", reason: "missing" };
    if (!readable(oldIdx, guid) || !readable(newIdx, guid)) return incomplete;
    return modified(oldIdx, newIdx, guid) ? { guid, result: "different", reason: "modified" }
      : { guid, result: "matched", reason: "retained" };
  });
}
