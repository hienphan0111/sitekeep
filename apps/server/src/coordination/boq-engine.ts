import type { BoqConfig, BoqElement, BoqLine, BoqRate, BoqResult, BoqSide } from "@sitekeep/shared";
import type { ElementView, ModelIndex } from "../model/model-index.js";

export interface BoqSource {
  index: ModelIndex;
  elementCount: number | null;
}

const SCALE = 1_000_000;
const text = (value: string | null) => (value ?? "").trim().normalize("NFC").toLowerCase();
const classKey = (value: string) => text(value).replace(/^ifc/, "");
const key = (cls: string, type: string, material: string) => JSON.stringify([cls, type, material]);

// undefined = no matching rule. null = conflicting codes at the same specificity.
type Match = string | null | undefined;
function combine(a: Match, b: Match): Match {
  if (a === undefined) return b;
  if (b === undefined || a === b) return a;
  return null;
}

function mapping(config: BoqConfig) {
  const rates = new Map(config.rates.map(rate => [rate.code, rate]));
  const rules = new Map<string, Match>();
  for (const rule of config.rules) {
    const k = key(classKey(rule.ifcClass), text(rule.type), text(rule.material));
    rules.set(k, combine(rules.get(k), rule.code));
  }
  const overrides = new Map<string, Match>();
  for (const { guid, code } of config.overrides) overrides.set(guid, combine(overrides.get(guid), code));

  function auto(e: ElementView) {
    const cls = classKey(e.cls), type = text(e.type), material = text(e.material);
    const specific = type && material ? rules.get(key(cls, type, material)) : undefined;
    if (specific !== undefined) return specific;
    const partial = combine(type ? rules.get(key(cls, type, "")) : undefined,
      material ? rules.get(key(cls, "", material)) : undefined);
    return partial !== undefined ? partial : rules.get(key(cls, "", ""));
  }

  return (e: ElementView) => {
    const manual = overrides.has(e.guid);
    const code = manual ? overrides.get(e.guid) : auto(e);
    return { manual, conflict: code === null, rate: code ? rates.get(code) : undefined };
  };
}

// Shift the decimal point before rounding. In binary floats e.g. 0.0001245 * 1e6 falls just below 124.5.
function micros(value: number) {
  const [digits, exponent] = String(value).split("e");
  return Math.round(Number(digits + "e" + (Number(exponent ?? 0) + 6)));
}

function measure(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  const q = micros(value);
  return Number.isSafeInteger(q) ? q / SCALE : null;
}

// Sum the displayed six-place quantities, then round once per work item, to the nearest VND.
function priceLine(rate: BoqRate, group: BoqElement[]): BoqLine {
  const line: BoqLine = { ...rate, count: group.length, quantity: null, amount: null };
  if (group.some(e => e.quantity === null)) return line;
  const q = group.reduce((sum,e) => sum + micros(e.quantity!), 0);
  if (Number.isSafeInteger(q) && micros(q / SCALE) === q) {
    line.quantity = q / SCALE;
    if (rate.price === null) return line;
    if (Number.isSafeInteger(rate.price) && rate.price >= 0) {
      const amount = Number((BigInt(q) * BigInt(rate.price) + 500_000n) / 1_000_000n);
      if (Number.isSafeInteger(amount)) {
        line.amount = amount;
        return line;
      }
    }
  }
  for (const row of group) row.issue = "overflow";
  return line;
}

function calculateSide(source: BoqSource, match: ReturnType<typeof mapping>, excluded: ReadonlySet<string>,
  scope: ReadonlySet<string> | undefined, missingScope: boolean): BoqSide {
  const { index } = source;
  const groups = new Map<BoqRate, BoqElement[]>();
  const elements: BoqElement[] = [];
  for (const guid of index.guids) {
    if (scope && !scope.has(guid)) continue;
    const e = index.element(guid)!;
    if (excluded.has(guid)) {
      elements.push({ guid, ifcClass:e.cls, name:e.name, storey:e.storey, type:e.type, material:e.material,
        volume:null, area:null, length:null, lengthFrom:null, code:null, manual:false, quantity:null, issue:"duplicate" });
      continue;
    }
    const { rate, manual, conflict } = match(e);
    const m = index.hasMeasures ? index.measure(guid) : null;
    const volume = measure(m?.volume), area = measure(m?.area), length = measure(m?.length);
    const quantity = !rate ? null : rate.unit === "count" ? 1 : { volume, area, length }[rate.unit];
    const raw = rate && rate.unit !== "count" ? m?.[rate.unit] : null;
    const missing = raw != null && Number.isFinite(raw) && raw >= 0 ? "overflow" : "unmeasured";
    const issue = conflict ? "ambiguous" : !rate ? "unmapped" : quantity === null ? missing
      : rate.price === null ? "unpriced" : null;
    const row: BoqElement = {
      guid, ifcClass:e.cls, name:e.name, storey:e.storey, type:e.type, material:e.material,
      volume, area, length, lengthFrom:length === null ? null : m?.lengthFrom ?? null,
      code:rate?.code ?? null, manual, quantity, issue,
    };
    elements.push(row);
    if (rate) {
      const group = groups.get(rate) ?? [];
      group.push(row);
      groups.set(rate, group);
    }
  }

  const lines: BoqLine[] = [];
  let pricedCount = 0, sum = 0;
  for (const [rate, group] of groups) {
    const line = priceLine(rate, group);
    lines.push(line);
    if (line.amount !== null) {
      sum += line.amount;
      pricedCount += group.length;
    }
  }
  const subtotal = Number.isSafeInteger(sum) ? sum : null;
  lines.sort((a,b) => a.code.localeCompare(b.code));
  // The IFC summary also counts elements skipped by the index for missing or repeated GlobalIds.
  // A nonempty model can still have an empty scoped side for a genuine addition or deletion.
  const incomplete = missingScope || !index.size || !Array.isArray(index.file.ambiguousGuids)
    || (source.elementCount !== null && source.elementCount !== index.size);
  const total = !incomplete && pricedCount === elements.length ? subtotal : null;
  return { elements, lines, subtotal, pricedCount, incomplete, total };
}

export function calculateBoq(config: BoqConfig, before: BoqSource | null, after: BoqSource,
  scope?: ReadonlySet<string>): BoqResult {
  const match = mapping(config);
  // Duplicates on either side invalidate the ID on both sides, including any manual assignment.
  const excluded = new Set<string>();
  for (const source of [before, after]) {
    if (!source) continue;
    for (const guid of source.index.file.ambiguousGuids ?? []) excluded.add(guid);
    for (const guid of source.index.guids) {
      if (!/^[0-3][0-9A-Za-z_$]{21}$/.test(guid) || /^0+$/.test(guid)) excluded.add(guid);
    }
  }
  const missingScope = !!scope && (!scope.size || [...scope].some(id => !before?.index.has(id) && !after.index.has(id)));
  const a = before && calculateSide(before, match, excluded, scope, missingScope);
  const b = calculateSide(after, match, excluded, scope, missingScope);
  return { before:a, after:b, delta:a?.total == null || b.total === null ? null : b.total - a.total };
}
