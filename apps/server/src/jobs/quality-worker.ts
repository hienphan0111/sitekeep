/** Keep the IFC reader off the request thread. Only structured, bounded findings leave this worker. */
import { createHash } from "node:crypto";
import { openSync, closeSync, readSync, fstatSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import * as IFC from "web-ifc";
import { StepLines, StepShapeHasher, qualityCodes, type QualityCode, type QualityResult, type QualityRules } from "@sitekeep/shared";

const { path, wasmDir, rules } = workerData as { path: string; wasmDir: string; rules: QualityRules };
const skip = new Set(["IFCSITE","IFCBUILDING","IFCBUILDINGSTOREY","IFCSPACE","IFCGRID","IFCFACILITY","IFCFACILITYPART",
  "IFCBRIDGE","IFCBRIDGEPART","IFCROAD","IFCROADPART","IFCRAILWAY","IFCRAILWAYPART","IFCMARINEFACILITY",
  "IFCMARINEPART","IFCSPATIALZONE","IFCEXTERNALSPATIALELEMENT","IFCOPENINGELEMENT","IFCOPENINGSTANDARDCASE","IFCVIRTUALELEMENT"]);
const value = (v: unknown): unknown => v && typeof v === "object" && "value" in v ? v.value : v;
const text = (v: unknown) => String(value(v) ?? "").trim();
const ref = (v: unknown) => Number(value(v)) || 0;
const number = (v: unknown) => text(v) ? Number(value(v)) : NaN;
const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const valid = (v: unknown) => !!text(v) && !["NOTDEFINED","$","*"].includes(text(v).toUpperCase());

async function run(): Promise<QualityResult & { identities: Map<string,string> }> {
  const api = new IFC.IfcAPI();
  api.SetWasmPath(wasmDir, true);
  await api.Init();
  const fd = openSync(path,"r");
  try {
    if (fstatSync(fd).size > 512 * 1024 * 1024) throw Error("limit");
    const read = (offset: number, size: number) => {
      const bytes = new Uint8Array(size);
      return bytes.subarray(0, readSync(fd, bytes, 0, size, offset));
    };
    const model = api.OpenModelFromCallback(read);
    if (model < 0 || api.GetMaxExpressID(model) > 20_000_000) throw Error("invalid");
    const shapes = new StepShapeHasher(StepLines.scan(read, api.GetMaxExpressID(model)),
      b => createHash("sha256").update(b).digest("hex"));
    function* ids(type: number) {
      const list = api.GetLineIDsWithType(model,type);
      for (let i=0; i<list.size(); i++) yield list.get(i);
    }
    const line = (id: number) => id ? api.GetLine(model,id) : undefined;
    const get = (handle: unknown) => line(ref(handle));
    const result: QualityResult = {
      elements: 0, issues: [], frame: null, elevations: [], grids: [],
      checks: Object.fromEntries(qualityCodes.map(c => [c,{ total:0, failed:0 }])) as QualityResult["checks"],
    };
    const check = (code: QualityCode, ok: boolean, detail: string, expressId=0, guid="", kind="") => {
      result.checks[code].total++;
      if (ok) return;
      result.checks[code].failed++;
      if (result.issues.length < 500) result.issues.push({code, expressId, guid:guid.slice(0,64), kind, detail:detail.slice(0,240)});
    };
    const project = line([...ids(IFC.IFCPROJECT)][0] ?? 0);
    if (!project) throw Error("project");
    function metres(id: number, depth=0): number {
      const u = line(id);
      if (!u || depth>3 || text(u.UnitType)!=="LENGTHUNIT") return NaN;
      if (text(u.Name)==="METRE") return new Map([["",1],["MILLI",.001],["CENTI",.01],["DECI",.1],["KILO",1000]]).get(text(u.Prefix)) ?? NaN;
      const f = get(u.ConversionFactor);
      return f ? number(f.ValueComponent) * metres(ref(f.UnitComponent),depth+1) : NaN;
    }
    const scale = array(get(project.UnitsInContext)?.Units).map(u=>metres(ref(u))).find(n=>n>0 && Number.isFinite(n)) ?? NaN;
    const tolerance = rules.toleranceMm / 1000 + 1e-9;
    const context = array(project.RepresentationContexts).map(get).find(c=>number(c?.CoordinateSpaceDimension)===3);
    const wcs = get(context?.WorldCoordinateSystem);
    const origin = array(get(wcs?.Location)?.Coordinates).map(n=>number(n)*scale);
    const direction = (handle: unknown, fallback: number[]) => handle ? array(get(handle)?.DirectionRatios).map(number) : fallback;
    const [x=NaN,y=NaN,z=0] = direction(wcs?.RefDirection,[1,0,0]);
    const [a=NaN,b=NaN,c=NaN] = direction(wcs?.Axis,[0,0,1]);
    const angle = Math.atan2(y,x)*180/Math.PI;
    if (origin.length===3 && origin.every(Number.isFinite) && Number.isFinite(angle) && Math.hypot(x,y)>0 &&
        Math.abs(z)<1e-6 && Math.hypot(a,b)<1e-6 && c>0) result.frame = {origin, angle};
    check("frame", !!result.frame, "IfcGeometricRepresentationContext.WorldCoordinateSystem");
    if (rules.origin) check("frame", !!result.frame && rules.origin.every((n,i)=>Math.abs(n-origin[i]!)<=tolerance), "XYZ · "+rules.origin.join(" / ")+" m");
    if (rules.angle!==null) check("frame", !!result.frame && Math.abs(((angle-rules.angle+900)%360)-180)<=.01, "X · "+rules.angle+"°");
    for (const id of ids(IFC.IFCBUILDINGSTOREY)) {
      const storey = line(id);
      const h = number(storey?.Elevation)*scale;
      check("level", Number.isFinite(h), "IfcBuildingStorey.Elevation",id,text(storey?.GlobalId),"IfcBuildingStorey");
      if (Number.isFinite(h)) result.elevations.push(h);
    }
    if (!result.checks.level.total) check("level",false,"IfcBuildingStorey");
    for (const h of rules.elevations) check("level",result.elevations.some(n=>Math.abs(n-h)<=tolerance), h+" m");
    for (const id of ids(IFC.IFCGRID)) {
      const grid = line(id);
      const tags = new Set<string>();
      for (const axis of [...array(grid?.UAxes),...array(grid?.VAxes),...array(grid?.WAxes)]) {
        const name = text(get(axis)?.AxisTag);
        check("grid", !!name && !tags.has(name), "IfcGridAxis.AxisTag · "+name, ref(axis),"","IfcGridAxis");
        if (name) tags.add(name);
      }
      if (!tags.size) check("grid", false, "IfcGrid",id);
      result.grids.push(...tags);
    }
    for (const tag of rules.grids) check("grid",result.grids.includes(tag),tag);
    const sets = new Map<number,number[]>();
    const types = new Map<number,number>();
    const classified = new Set<number>();
    for (const type of [IFC.IFCRELDEFINESBYPROPERTIES, IFC.IFCRELDEFINESBYTYPE, IFC.IFCRELASSOCIATESCLASSIFICATION]) {
      for (const id of ids(type)) {
        const rel = line(id);
        const cls = get(rel?.RelatingClassification);
        for (const item of array(rel?.RelatedObjects)) {
          const eid = ref(item);
          if (type===IFC.IFCRELDEFINESBYTYPE) types.set(eid,ref(rel.RelatingType));
          else if (type===IFC.IFCRELDEFINESBYPROPERTIES) {
            if (!sets.has(eid)) sets.set(eid,[]);
            sets.get(eid)!.push(ref(rel.RelatingPropertyDefinition));
          } else if (valid(cls?.Identification ?? cls?.ItemReference)) classified.add(eid);
        }
      }
    }
    const properties = new Map<number,Map<string,boolean>>();
    function fields(id: number) {
      if (!properties.has(id)) {
        const set = line(id);
        const values = new Map<string,boolean>();
        for (const item of array(set?.HasProperties ?? set?.Quantities)) {
          const p = get(item);
          const v = p?.NominalValue ?? p?.LengthValue ?? p?.AreaValue ?? p?.VolumeValue ?? p?.CountValue ?? p?.WeightValue ?? p?.TimeValue;
          values.set(text(set?.Name)+"."+text(p?.Name),valid(v) || array(p?.EnumerationValues ?? p?.ListValues).some(valid));
        }
        properties.set(id,values);
      }
      return properties.get(id)!;
    }
    const identities = new Map<string,string>();
    const seen = new Map<string,number>();
    for (const type of api.GetAllTypesOfModel(model)) {
      const kind = type.typeName.toUpperCase();
      if (!api.IsIfcElement(type.typeID) || skip.has(kind)) continue;
      const required = rules.requirements.flatMap(r => {
        const sep = r.indexOf(":");
        const scope = r.slice(0,sep).toUpperCase();
        return scope==="*" || scope===kind ? [r.slice(sep+1)] : [];
      });
      for (const id of ids(type.typeID)) {
        if (++result.elements>100000) throw Error("limit");
        const item = line(id);
        const guid = text(item?.GlobalId);
        const unique = /^[0-3][0-9A-Za-z_$]{21}$/.test(guid) && !identities.has(guid);
        check("identity",unique,"GlobalId",id,guid,kind);
        if (unique || identities.has(guid)) identities.set(guid,unique ? kind : "");
        check("identity",valid(item?.Name),"Name",id,guid,kind);
        const owner = types.get(id) ?? 0;
        if (rules.classification) check("classification",classified.has(id) || classified.has(owner),"IfcClassificationReference",id,guid,kind);
        if (required.length) {
          const all = [...array(line(owner)?.HasPropertySets).map(ref), ...sets.get(id) ?? []].map(fields);
          for (const key of required) {
            let ok = false;
            for (const set of all) if (set.has(key)) ok = set.get(key)!;
            check("property", ok, key, id,guid,kind);
          }
        }
        const placement = shapes.shape(ref(item?.ObjectPlacement));
        const body = shapes.shape(ref(item?.Representation));
        if (placement && body) {
          const key = [kind,placement,body].join("/");
          const prior = seen.get(key);
          const before = result.issues.length;
          check("duplicate", !prior, "#"+prior,id,guid,kind);
          if (prior && result.issues.length>before) result.issues[before]!.peer = text(line(prior)?.GlobalId).slice(0,64);
          if (!prior) seen.set(key,id);
        }
      }
    }
    if (!result.elements) throw Error("empty");
    result.elevations.sort((a,b)=>a-b);
    result.elevations = result.elevations.slice(0,200);
    result.grids = result.grids.slice(0,200).map(s=>s.slice(0,80));
    api.CloseModel(model);
    return { ...result, identities };
  } finally { closeSync(fd); }
}
run().then(result=>parentPort?.postMessage({ type:"done", ...result }),
  ()=>parentPort?.postMessage({ type:"error", message:"IFC" }));
