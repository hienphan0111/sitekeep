import type { QualityRules } from "@sitekeep/shared";

export function editRules(r: QualityRules) {
  return { ...r, minimum:String(r.minimum), angle:String(r.angle ?? ""), origin:r.origin?.join(" ") ?? "",
    grids:r.grids.join("\n"), elevations:r.elevations.join("\n"), requirements:r.requirements.join("\n"),
    toleranceMm:String(r.toleranceMm) };
}

const lines = (text:string) => text.split("\n").map(s=>s.trim()).filter(Boolean);
const decimal = (s:string) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim()) ? Number(s) : NaN;
export function parseRules(input: ReturnType<typeof editRules>): QualityRules | null {
  const minimum = decimal(input.minimum);
  const angle = input.angle.trim() ? decimal(input.angle) : null;
  const toleranceMm = decimal(input.toleranceMm);
  const origin = input.origin.trim() ? input.origin.trim().split(/\s+/).map(decimal) : null;
  const elevations = lines(input.elevations).map(decimal);
  const requirements = lines(input.requirements);
  const grids = lines(input.grids);
  if (!Number.isInteger(minimum) || minimum<0 || minimum>100 || !(toleranceMm>=0 && toleranceMm<=10000) ||
    (angle!==null && !(Math.abs(angle)<=360)) || (origin && origin.length!==3) ||
    [...elevations,...origin ?? []].some(n=>!(Math.abs(n)<=1e8)) ||
    grids.length>200 || elevations.length>200 || requirements.length>60 || grids.some(s=>s.length>60) ||
    requirements.some(s=>s.length>180 || !/^(?:\*|IFC[A-Z0-9]+):[^.:\r\n]+\.[^:\r\n]+$/i.test(s)) ||
    [grids,elevations,requirements].some(a=>new Set<unknown>(a).size!==a.length)) return null;
  return { minimum, angle, toleranceMm, origin, elevations, requirements, grids, classification:input.classification };
}
