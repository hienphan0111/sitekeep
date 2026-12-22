/**
 * Worker thread: converts an IFC file to That Open Fragments and extracts a summary.
 * Optionally also writes an element index (GlobalId → class, name, propsHash) used for
 * version comparison.
 * Kept free of relative imports so Node can run it directly (also as .ts in dev/tests).
 *
 * Roles (jobs/queue.ts runIfcWorker):
 * - "all" (default): summary, index and viewer file one after the other in this thread;
 * - "index": summary and index only, the mesh quantities left to the "convert" worker running
 *   alongside (the express ids of elements lacking quantities come back in the result);
 * - "convert": the viewer file only, measuring the meshes the conversion tessellates anyway; with
 *   `indexPath` it waits for the parent's {type: "lacking"} message and adds the quantities to the index.
 * The viewer file is written as raw Fragments compressed with brotli (VIEWER_ENCODING).
 */
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, fstatSync, openSync, readSync, truncateSync, writeFileSync } from "node:fs";
import { setPriority } from "node:os";
import { parentPort, workerData } from "node:worker_threads";
import { constants as zlibConstants, brotliCompressSync } from "node:zlib";
import { IfcImporter } from "@thatopen/fragments";
import * as WebIFC from "web-ifc";
import { StepLines, StepShapeHasher, consistentWinding, elementColours, isUnstyledColour, measureMesh, polylineLength3d, type IfcLineReader, type MeshPiece } from "@sitekeep/shared";

interface Input {
  inputPath: string;
  /** Fragments output; omitted when only the comparison index is built. */
  outputPath?: string;
  /** Element index output (compact JSON). */
  indexPath?: string;
  wasmDir: string;
  /** web-ifc CIRCLE_SEGMENTS for the Fragments conversion (default 12 is web-ifc's own). */
  circleSegments?: number;
  role?: "all" | "index" | "convert";
  /** Thread priority (Linux nice, 0–19): conversions give way to web requests. */
  nice?: number;
}

const { inputPath, outputPath, indexPath, wasmDir, circleSegments, role = "all", nice } = workerData as Input;

// On Linux a thread has its own nice value; 0 = this thread only. Elsewhere it would be the whole process.
if (nice && process.platform === "linux") {
  try {
    setPriority(0, nice);
  } catch {
    /* not allowed: runs at normal priority */
  }
}

/** Spatial structure and openings are not counted as building elements. */
const NOT_ELEMENTS = new Set([
  "IFCSITE",
  "IFCBUILDING",
  "IFCBUILDINGSTOREY",
  "IFCSPACE",
  "IFCFACILITY",
  "IFCFACILITYPART",
  "IFCBRIDGE",
  "IFCBRIDGEPART",
  "IFCROAD",
  "IFCROADPART",
  "IFCRAILWAY",
  "IFCRAILWAYPART",
  "IFCMARINEFACILITY",
  "IFCMARINEPART",
  "IFCSPATIALZONE",
  "IFCEXTERNALSPATIALELEMENT",
  "IFCOPENINGELEMENT",
  "IFCOPENINGSTANDARDCASE",
  "IFCVIRTUALELEMENT",
]);

function reader(fd: number) {
  const chunk = 4 * 1024 * 1024;
  const buffer = new Uint8Array(chunk);
  return (offset: number, size = chunk) => {
    const buf = size <= chunk ? buffer : new Uint8Array(size);
    const n = readSync(fd, buf, 0, Math.min(size, buf.length), offset);
    return buf.subarray(0, n);
  };
}

async function summarize() {
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(wasmDir, true);
  await api.Init();
  const fd = openSync(inputPath, "r");
  try {
    const read = reader(fd);
    const modelId = api.OpenModelFromCallback((offset: number, size: number) => read(offset, size));
    const schema = api.GetModelSchema(modelId);
    const byClass: Record<string, number> = {};
    let elementCount = 0;
    for (const t of api.GetAllTypesOfModel(modelId)) {
      if (!api.IsIfcElement(t.typeID) || NOT_ELEMENTS.has(t.typeName.toUpperCase())) continue;
      const n = api.GetLineIDsWithType(modelId, t.typeID).size();
      if (!n) continue;
      byClass[t.typeName] = n;
      elementCount += n;
    }
    let projectName: string | null = null;
    // IfcProject GlobalId: BCF header files name the model by it.
    let projectGuid: string | null = null;
    const projects = api.GetLineIDsWithType(modelId, WebIFC.IFCPROJECT);
    if (projects.size() > 0) {
      const p = api.GetLine(modelId, projects.get(0));
      projectName = (p?.LongName?.value as string) || (p?.Name?.value as string) || null;
      projectGuid = (p?.GlobalId?.value as string) || null;
    }
    api.CloseModel(modelId);
    // Lets the WebAssembly memory of this reader go (it only grows): the conversion after it needs its own.
    api.Dispose();
    return { schema, projectName, projectGuid, elementCount, byClass };
  } finally {
    closeSync(fd);
  }
}

/**
 * Element index for version comparison and "Modele sor": every building element with a GlobalId →
 * [class, name, propsHash]. The hash covers the element's own attributes, its placement
 * chain, its type and the property / quantity sets assigned to it or its type. Express ids,
 * owner history and nested GlobalIds are left out so a re-export of an unchanged model
 * gives the same hashes. Keys are sorted, numbers rounded to 1e-6.
 *
 * Format 2 adds per element (`details`): express id, storey, type name, material, a placement hash
 * and the flattened property / quantity values ("Pset.Name" → value, type values first, then the
 * instance's). Keys and values are interned (`keys`, `vals`) to keep the file small. Two optional
 * entries follow: the keys whose value comes from the element's type (parameter changes ask
 * whether to change the type or override on the element) and the type's GlobalId.
 */
async function buildIndex(path: string, meshes: "measure" | "external" = "measure") {
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(wasmDir, true);
  await api.Init();
  const fd = openSync(inputPath, "r");
  try {
    const read = reader(fd);
    // The derivative's circle segments: a 12-sided pipe would measure ~4.5 % short of its volume.
    const modelId = api.OpenModelFromCallback((offset: number, size: number) => read(offset, size), { CIRCLE_SEGMENTS: circleSegments ?? 12 });

    // Property definitions and types per element, from the relationship entities.
    const psetsOf = new Map<number, number[]>();
    const typeOf = new Map<number, number>();
    const rels = api.GetLineIDsWithType(modelId, WebIFC.IFCRELDEFINESBYPROPERTIES);
    for (let i = 0; i < rels.size(); i++) {
      const rel = api.GetLine(modelId, rels.get(i));
      const def = ref(rel?.RelatingPropertyDefinition);
      if (def === null) continue;
      for (const o of asArray(rel.RelatedObjects)) {
        const oid = ref(o);
        if (oid === null) continue;
        const list = psetsOf.get(oid);
        if (list) list.push(def);
        else psetsOf.set(oid, [def]);
      }
    }
    const typeRels = api.GetLineIDsWithType(modelId, WebIFC.IFCRELDEFINESBYTYPE);
    for (let i = 0; i < typeRels.size(); i++) {
      const rel = api.GetLine(modelId, typeRels.get(i));
      const t = ref(rel?.RelatingType);
      if (t === null) continue;
      for (const o of asArray(rel.RelatedObjects)) {
        const oid = ref(o);
        if (oid !== null) typeOf.set(oid, t);
      }
    }

    const definitions = new Map<number, unknown>();
    const definitionValues = new Map<number, [string, unknown][]>();
    const definition = (defId: number) => {
      if (!definitions.has(defId)) {
        const line = api.GetLine(modelId, defId, true);
        definitions.set(defId, propertyDefinition(line));
        definitionValues.set(defId, propertyValues(line));
      }
      return definitions.get(defId);
    };
    const valuesOf = (defId: number) => {
      definition(defId);
      return definitionValues.get(defId) ?? [];
    };

    // Spatial structure: storeys, containment and decomposition (parts inherit their parent's storey).
    const storeyIds = api.GetLineIDsWithType(modelId, WebIFC.IFCBUILDINGSTOREY);
    const storeyList: { id: number; name: string; elevation: number | null }[] = [];
    for (let i = 0; i < storeyIds.size(); i++) {
      const sid = storeyIds.get(i);
      const st = api.GetLine(modelId, sid);
      const nm = primitive(st?.Name) ?? primitive(st?.LongName);
      const el = primitive(st?.Elevation);
      storeyList.push({ id: sid, name: typeof nm === "string" && nm ? nm : `Kat #${sid}`, elevation: typeof el === "number" ? el : null });
    }
    storeyList.sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0));
    const storeyIndex = new Map(storeyList.map((st, i) => [st.id, i]));
    const containedIn = new Map<number, number>();
    const parentOf = new Map<number, number>();
    const linkRel = (relType: number, fromKey: string, toKey: string, map: Map<number, number>) => {
      const list = api.GetLineIDsWithType(modelId, relType);
      for (let i = 0; i < list.size(); i++) {
        const rel = api.GetLine(modelId, list.get(i));
        const target = ref(rel?.[fromKey]);
        if (target === null) continue;
        for (const o of asArray(rel[toKey])) {
          const oid = ref(o);
          if (oid !== null && !map.has(oid)) map.set(oid, target);
        }
      }
    };
    linkRel(WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE, "RelatingStructure", "RelatedElements", containedIn);
    linkRel(WebIFC.IFCRELAGGREGATES, "RelatingObject", "RelatedObjects", parentOf);
    const storeyOf = (id: number): number => {
      let cur: number | undefined = id;
      for (let depth = 0; cur !== undefined && depth < 30; depth++) {
        const idx = storeyIndex.get(cur);
        if (idx !== undefined) return idx;
        cur = containedIn.get(cur) ?? parentOf.get(cur);
      }
      return -1;
    };

    // Materials (the element's own, else its type's).
    const materialOfObject = new Map<number, number>();
    linkRel(WebIFC.IFCRELASSOCIATESMATERIAL, "RelatingMaterial", "RelatedObjects", materialOfObject);
    const materialNames = new Map<number, string | null>();
    const collectMaterialNames = (id: number, out: string[], depth: number): void => {
      if (depth > 6 || out.length > 6) return;
      const line = api.GetLine(modelId, id);
      if (!line) return;
      let nested = false;
      for (const k of ["ForLayerSet", "ForProfileSet", "Material"]) {
        const r = ref(line[k]);
        if (r !== null) {
          nested = true;
          collectMaterialNames(r, out, depth + 1);
        }
      }
      for (const k of ["MaterialLayers", "Materials", "MaterialConstituents", "MaterialProfiles"]) {
        for (const item of asArray(line[k])) {
          const r = ref(item);
          if (r !== null) {
            nested = true;
            collectMaterialNames(r, out, depth + 1);
          }
        }
      }
      if (!nested) {
        const nm = primitive(line.Name);
        if (typeof nm === "string" && nm.trim()) out.push(nm.trim());
      }
    };
    const materialName = (matId: number): string | null => {
      if (!materialNames.has(matId)) {
        const names: string[] = [];
        collectMaterialNames(matId, names, 0);
        materialNames.set(matId, names.length ? [...new Set(names)].slice(0, 3).join(" / ") : null);
      }
      return materialNames.get(matId) ?? null;
    };

    // Interned keys and values of the details table.
    const keys: string[] = [];
    const keyIds = new Map<string, number>();
    const vals: (string | number | boolean)[] = [];
    const valIds = new Map<string, number>();
    const keyId = (k: string) => {
      let i = keyIds.get(k);
      if (i === undefined) keyIds.set(k, (i = keys.push(k) - 1));
      return i;
    };
    const valId = (v: string | number | boolean) => {
      const sig = `${typeof v}:${String(v)}`;
      let i = valIds.get(sig);
      if (i === undefined) valIds.set(sig, (i = vals.push(v) - 1));
      return i;
    };
    const typeNames = new Map<number, string | null>();
    const typeName = (typeId: number) => {
      if (!typeNames.has(typeId)) {
        const nm = primitive(api.GetLine(modelId, typeId)?.Name);
        typeNames.set(typeId, typeof nm === "string" && nm ? nm : null);
      }
      return typeNames.get(typeId) ?? null;
    };
    const typeSets = new Map<number, number[]>();
    const typeSetIds = (typeId: number) => {
      if (!typeSets.has(typeId))
        typeSets.set(
          typeId,
          asArray(api.GetLine(modelId, typeId)?.HasPropertySets)
            .map(ref)
            .filter((x): x is number => x !== null),
        );
      return typeSets.get(typeId)!;
    };
    const details: Record<string, [number, number, number, number, string, number[], number[], number]> = {};
    // Shape fingerprint per element (FP-1 version comparison): the representation tree, references
    // replaced by the fingerprints of what they point at (express ids left out), memoised per entity.
    const geom: Record<string, string> = {};
    /** Elements with a body, measured from their mesh below (`lacking`: their sets have neither a volume nor an area). */
    const meshFor = new Map<number, { guid: string; shape: number; lacking: boolean }>();
    // Format 2: hashed from the entity text in the file (step-shapes.ts in @sitekeep/shared), not
    // through GetLine, which built an object per coordinate (75 s of a 4.5 min Revit model).
    const readOwn = (offset: number, size: number) => {
      // Own buffer per read: a fingerprint reads its references while it still walks its own text.
      const b = new Uint8Array(size);
      return b.subarray(0, readSync(fd, b, 0, size, offset));
    };
    const shapes = new StepShapeHasher(StepLines.scan(readOwn, api.GetMaxExpressID(modelId)), digest);
    const shapeOf = (id: number) => shapes.shape(id);
    const typeGuids = new Map<number, string | null>();
    const typeGuid = (typeId: number) => {
      if (!typeGuids.has(typeId)) {
        const g = primitive(api.GetLine(modelId, typeId)?.GlobalId);
        typeGuids.set(typeId, typeof g === "string" && g ? g : null);
      }
      return typeGuids.get(typeId) ?? null;
    };
    const types = new Map<number, unknown>();
    const typeInfo = (typeId: number) => {
      if (!types.has(typeId)) {
        const t = api.GetLine(modelId, typeId);
        const sets = asArray(t?.HasPropertySets)
          .map(ref)
          .filter((x): x is number => x !== null)
          .map(definition);
        types.set(typeId, {
          class: api.GetNameFromTypeCode(api.GetLineType(modelId, typeId)),
          attrs: scalarAttributes(t),
          sets: sortedSets(sets),
        });
      }
      return types.get(typeId);
    };

    const elements: Record<string, [string, string | null, string]> = Object.create(null);
    const ambiguousGuids=new Set<string>();
    let elementCount = 0;
    for (const t of api.GetAllTypesOfModel(modelId)) {
      if (!api.IsIfcElement(t.typeID) || NOT_ELEMENTS.has(t.typeName.toUpperCase())) continue;
      const ids = api.GetLineIDsWithType(modelId, t.typeID);
      for (let i = 0; i < ids.size(); i++) {
        const eid = ids.get(i);
        const line = api.GetLine(modelId, eid);
        const guid = primitive(line?.GlobalId);
        if (typeof guid !== "string" || !guid) continue;
        if (Object.hasOwn(elements,guid)) ambiguousGuids.add(guid);
        const placementId = ref(line.ObjectPlacement);
        const typeId = typeOf.get(eid);
        const content = {
          attrs: scalarAttributes(line),
          placement: placementId === null ? null : plain(api.GetLine(modelId, placementId, true)),
          type: typeId === undefined ? null : typeInfo(typeId),
          sets: sortedSets((psetsOf.get(eid) ?? []).map(definition)),
        };
        const name = primitive(line.Name);
        elements[guid] = [t.typeName, typeof name === "string" ? name : null, hash(stableStringify(content))];
        const shapeId = ref(line.Representation);
        if (shapeId !== null) {
          try {
            geom[guid] = shapeOf(shapeId);
          } catch {
            /* an unreadable shape is not compared */
          }
        }
        elementCount++;

        const props = new Map<string, unknown>();
        // Keys whose value comes from the type (not overridden by the element's own sets).
        const fromType = new Set<string>();
        const addSets = (ids: number[], type: boolean) => {
          for (const d of ids)
            for (const [k, v] of valuesOf(d)) {
              props.set(k, v);
              if (type) fromType.add(k);
              else fromType.delete(k);
            }
        };
        if (typeId !== undefined) addSets(typeSetIds(typeId), true);
        addSets(psetsOf.get(eid) ?? [], false);
        for (const attr of ["ObjectType", "Tag", "PredefinedType", "Description"]) {
          const v = content.attrs[attr];
          if (typeof v === "string" && v.trim() && v !== "NOTDEFINED" && v !== "USERDEFINED") props.set(`Attr.${attr}`, v.trim());
        }
        const kv: number[] = [];
        const typeKv: number[] = [];
        for (const [k, v] of props) {
          if (typeof v === "string") {
            const sv = v.trim();
            if (!sv) continue;
            kv.push(keyId(k), valId(sv.length > 200 ? `${sv.slice(0, 200)}…` : sv));
          } else if (typeof v === "number" || typeof v === "boolean") kv.push(keyId(k), valId(v));
          else continue;
          if (fromType.has(k)) typeKv.push(keyId(k));
        }
        if (shapeId !== null) meshFor.set(eid, { guid, shape: shapeId, lacking: lacksQuantities(props) });
        const tGuid = typeId === undefined ? null : typeGuid(typeId);
        const tName = typeId === undefined ? null : typeName(typeId);
        const matId = materialOfObject.get(eid) ?? (typeId === undefined ? undefined : materialOfObject.get(typeId));
        const mat = matId === undefined ? null : materialName(matId);
        details[guid] = [
          eid,
          storeyOf(eid),
          tName === null ? -1 : valId(tName),
          mat === null ? -1 : valId(mat),
          hash(stableStringify(content.placement)),
          kv,
          typeKv,
          tGuid === null ? -1 : valId(tGuid),
        ];
      }
    }
    // Units and openings only feed the Metraj page; a model they cannot read still gets its core index.
    let units: ReturnType<typeof modelUnits> | undefined;
    let openings: ReturnType<typeof readOpenings> | undefined;
    try {
      units = modelUnits(api, modelId);
      openings = readOpenings(api, modelId, units.length);
    } catch (err) {
      console.warn(`ifc-worker: units/openings skipped: ${(err as Error).message}`);
    }
    let meshQ: ReturnType<typeof meshQuantities> | undefined;
    if (meshes === "measure")
      try {
        meshQ = meshQuantities(api, modelId, meshFor, units?.length ?? 1);
      } catch (err) {
        console.warn(`ifc-worker: mesh quantities skipped: ${(err as Error).message}`);
      }
    api.CloseModel(modelId);
    // Lets the WebAssembly memory of this reader go (it only grows): the conversion after it needs its own.
    api.Dispose();
    writeFileSync(
      path,
      JSON.stringify({
        v: 2,
        elements,
        ambiguousGuids: [...ambiguousGuids],
        storeys: storeyList.map((st) => ({ name: st.name, elevation: st.elevation })),
        keys,
        vals,
        details,
        geomV: GEOMETRY_FORMAT,
        geom,
        ...(units && { units }),
        ...(openings && { openingsV: OPENINGS_FORMAT, openings }),
        ...(meshQ && { meshQV: MESH_QUANTITIES_FORMAT, meshQ: meshQ.meshQ, measure: meshQ.measure }),
      }),
    );
    // Elements lacking quantities: the conversion's measurements fill meshQ for them (mergeMeasures).
    const lacking: number[] = [];
    for (const [eid, el] of meshFor) if (el.lacking) lacking.push(eid);
    return { elementCount, lacking };
  } finally {
    closeSync(fd);
  }
}

/** sha256 / base64url / 16 characters, as every hash in the index. */
function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("base64url").slice(0, 16);
}

/** Same as OPENINGS_FORMAT in version-index.ts (this file has no relative imports). */
const OPENINGS_FORMAT = 1;
/** Same as GEOMETRY_FORMAT in version-index.ts (2: fingerprints from the entity text, step-shapes.ts). */
const GEOMETRY_FORMAT = 2;
/** Same as MESH_QUANTITIES_FORMAT in version-index.ts. */
const MESH_QUANTITIES_FORMAT = 2;

/** Base quantity sets and Revit's Dimensions set, as the quantity inventory reads them. */
const QTO_SET = /^qto_|basequantities/i;
const DIMENSION_SET = /^(dimensions|boyutlar|ölçüler|olculer)$/i; // i18n-ok: IFC property set names (data)

/**
 * True when the element's quantity sets give neither a volume nor an area (the inventory would show
 * "—"). Elements with one of them (a column with its volume and length) are left as exported.
 */
function lacksQuantities(props: Map<string, unknown>): boolean {
  let volume = false;
  let area = false;
  for (const [k, v] of props) {
    if (typeof v !== "number" && typeof v !== "string") continue;
    const dot = k.lastIndexOf(".");
    const set = k.slice(0, Math.max(0, dot));
    const name = k.slice(dot + 1).toLowerCase();
    if (QTO_SET.test(set)) {
      if (name === "netvolume" || name === "grossvolume" || name === "volume") volume = true;
      if (name.endsWith("area")) area = true;
    } else if (DIMENSION_SET.test(set)) {
      if (name === "volume") volume = true;
      if (name === "area") area = true;
    }
    if (volume || area) return false;
  }
  return true;
}

/** Triangles measured for quantities at most (larger models leave the rest without computed values). */
const MESH_QUANTITY_MAX_TRIANGLES = 20_000_000;

/** Index entry of an element's geometry measures (IndexFile.measure in version-index.ts). */
type MeasureEntry = [number | null, number | null, number, number, number, number | null, "sweep" | "axis" | null];

/**
 * Quantities of every element with a body measured from its triangle mesh (web-ifc output scaled to
 * metres, openings already cut out; measureMesh in @sitekeep/shared) and its axis length read from
 * the IFC geometry:
 * - `meshQ`: volume and one-side area of the elements in `lacking` (no volume or area in their sets),
 *   read by modules built before `measure`;
 * - `measure`: volume, area, the oriented bounding box (longest first) and the axis length with its
 *   source for every element with a body. The inventory checks the model's own volumes against the
 *   box and gives linear elements (pipes, ducts, trays, beams) a length when the model has none.
 */
function meshQuantities(
  api: WebIFC.IfcAPI,
  modelId: number,
  elements: Map<number, { guid: string; shape: number; lacking: boolean }>,
  metres: number,
): { meshQ: Record<string, [number | null, number | null]>; measure: Record<string, MeasureEntry> } {
  const meshQ: Record<string, [number | null, number | null]> = {};
  const measure: Record<string, MeasureEntry> = {};
  const ids = [...elements.keys()].sort((a, b) => a - b);
  if (!ids.length) return { meshQ, measure };
  let triangles = 0;
  // One mesh per element: measured as it streams, so only one element's vertices are held at a time.
  api.StreamMeshes(
    modelId,
    ids,
    (mesh) => {
      if (triangles > MESH_QUANTITY_MAX_TRIANGLES) return;
      const el = elements.get(mesh.expressID);
      if (!el) return;
      const list: MeshPiece[] = [];
      const n = mesh.geometries.size();
      for (let i = 0; i < n; i++) {
        const pg = mesh.geometries.get(i);
        const geometry = api.GetGeometry(modelId, pg.geometryExpressID);
        const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
        const index = api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize());
        list.push({ vertices, index, matrix: Array.from(pg.flatTransformation) });
        triangles += Math.floor(index.length / 3);
        geometry.delete();
      }
      const m = measureMesh(list);
      if (!m.obb) return;
      if (el.lacking) meshQ[el.guid] = [m.volume, m.area];
      let axis: [number, "sweep" | "axis"] | null = null;
      try {
        axis = axisLength(api, modelId, el.shape, metres);
      } catch {
        /* an unreadable representation has no axis length */
      }
      measure[el.guid] = [m.volume, m.area, m.obb[0], m.obb[1], m.obb[2], axis ? axis[0] : null, axis ? axis[1] : null];
    },
    true,
  );
  return { meshQ, measure };
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Length of an element along its axis from its IFC geometry, in metres: the depth of the only
 * extrusion, or the directrix of the only sweep, of its Body representation (through mapped items and
 * boolean clippings); else the curve of its Axis representation. Null when neither gives one.
 */
function axisLength(api: WebIFC.IfcAPI, modelId: number, shapeId: number, metres: number): [number, "sweep" | "axis"] | null {
  const reps = asArray(api.GetLine(modelId, shapeId)?.Representations)
    .map(ref)
    .filter((id): id is number => id !== null)
    .map((id) => api.GetLine(modelId, id));
  const ident = (r: { RepresentationIdentifier?: unknown } | null | undefined) => String(primitive(r?.RepresentationIdentifier) ?? "");
  const items: [number, number][] = [];
  let ok = true;
  const collect = (id: number | null, scale: number, depth: number): void => {
    if (id === null || depth > 8 || items.length > 1) {
      ok = false;
      return;
    }
    const type = api.GetLineType(modelId, id);
    if (type === WebIFC.IFCMAPPEDITEM) {
      const line = api.GetLine(modelId, id);
      const target = api.GetLine(modelId, ref(line?.MappingTarget) ?? -1);
      const s = primitive(target?.Scale);
      const nonUniform = [primitive(target?.Scale2), primitive(target?.Scale3)].some((x) => typeof x === "number" && x !== (typeof s === "number" ? s : 1));
      if (nonUniform) {
        ok = false;
        return;
      }
      const map = api.GetLine(modelId, ref(line?.MappingSource) ?? -1);
      const rep = api.GetLine(modelId, ref(map?.MappedRepresentation) ?? -1);
      for (const it of asArray(rep?.Items)) collect(ref(it), scale * (typeof s === "number" ? s : 1), depth + 1);
      return;
    }
    if (type === WebIFC.IFCBOOLEANCLIPPINGRESULT || type === WebIFC.IFCBOOLEANRESULT) {
      const line = api.GetLine(modelId, id);
      if (type === WebIFC.IFCBOOLEANCLIPPINGRESULT || primitive(line?.Operator) === "DIFFERENCE") {
        collect(ref(line?.FirstOperand), scale, depth + 1);
        return;
      }
    }
    // Other items are only typed here: reading a mesh item (a face set with every coordinate) through
    // GetLine is what made this slow on Revit models.
    items.push([id, scale]);
  };
  for (const r of reps.filter((r) => ident(r) === "Body")) for (const it of asArray(r?.Items)) collect(ref(it), 1, 0);
  if (ok && items.length === 1) {
    const [id, scale] = items[0]!;
    const len = sweepLength(api, modelId, id);
    if (len !== null && len > 0) return [round4(len * scale * metres), "sweep"];
  }
  const axis = reps.find((r) => ident(r) === "Axis");
  let sum = 0;
  for (const it of asArray(axis?.Items)) {
    const len = curveLength(api, modelId, ref(it));
    if (len === null) return null;
    sum += len;
  }
  return sum > 0 ? [round4(sum * metres), "axis"] : null;
}

/** Extrusion depth or directrix length of a swept solid (model units); null for other solids. */
function sweepLength(api: WebIFC.IfcAPI, modelId: number, id: number): number | null {
  const type = api.GetLineType(modelId, id);
  if (type === WebIFC.IFCEXTRUDEDAREASOLID || type === WebIFC.IFCEXTRUDEDAREASOLIDTAPERED) {
    const d = primitive(api.GetLine(modelId, id)?.Depth);
    return typeof d === "number" ? d : null;
  }
  const directrixSweeps = [
    WebIFC.IFCSWEPTDISKSOLID,
    WebIFC.IFCSWEPTDISKSOLIDPOLYGONAL,
    WebIFC.IFCSURFACECURVESWEPTAREASOLID,
    WebIFC.IFCFIXEDREFERENCESWEPTAREASOLID,
    (WebIFC as unknown as Record<string, number>).IFCDIRECTRIXCURVESWEPTAREASOLID,
  ];
  if (directrixSweeps.includes(type)) {
    const line = api.GetLine(modelId, id);
    // A sweep over part of its directrix: the parameters are curve-specific, left to the mesh.
    if (primitive(line?.StartParam) !== null || primitive(line?.EndParam) !== null) return null;
    return curveLength(api, modelId, ref(line?.Directrix));
  }
  return null;
}

/** Length of a polyline, an indexed poly curve (arcs as chords) or a composite of them (model units). */
function curveLength(api: WebIFC.IfcAPI, modelId: number, id: number | null, depth = 0): number | null {
  if (id === null || depth > 8) return null;
  const type = api.GetLineType(modelId, id);
  const line = api.GetLine(modelId, id);
  const coords = (pointId: number | null): number[] | null => {
    const p = api.GetLine(modelId, pointId ?? -1);
    const c = asArray(p?.Coordinates).map(primitive);
    return c.length && c.every((x) => typeof x === "number") ? (c as number[]) : null;
  };
  if (type === WebIFC.IFCPOLYLINE) {
    const pts = asArray(line?.Points).map((p) => coords(ref(p)));
    return pts.length > 1 && pts.every((p) => p) ? polylineLength3d(pts as number[][]) : null;
  }
  if (type === WebIFC.IFCINDEXEDPOLYCURVE) {
    const list = api.GetLine(modelId, ref(line?.Points) ?? -1);
    const pts = asArray(list?.CoordList).map((row) => asArray(row).map(primitive));
    if (pts.length < 2 || !pts.every((p) => p.every((x) => typeof x === "number"))) return null;
    const segments = asArray(line?.Segments);
    if (!segments.length) return polylineLength3d(pts as number[][]);
    let s = 0;
    for (const seg of segments) {
      const idx = asArray((seg as { value?: unknown })?.value ?? seg).map(primitive);
      const run = idx.map((i) => (typeof i === "number" ? pts[i - 1] : undefined));
      if (run.length < 2 || run.some((p) => !p)) return null;
      s += polylineLength3d(run as number[][]);
    }
    return s;
  }
  if (type === WebIFC.IFCCOMPOSITECURVE) {
    let s = 0;
    for (const seg of asArray(line?.Segments)) {
      const segLine = api.GetLine(modelId, ref(seg) ?? -1);
      const len = curveLength(api, modelId, ref(segLine?.ParentCurve), depth + 1);
      if (len === null) return null;
      s += len;
    }
    return s > 0 ? s : null;
  }
  if (type === WebIFC.IFCTRIMMEDCURVE && api.GetLineType(modelId, ref(line?.BasisCurve) ?? -1) === WebIFC.IFCLINE) {
    const point = (trim: unknown) => asArray(trim).map(ref).find((r) => r !== null) ?? null;
    const a = coords(point(line?.Trim1));
    const b = coords(point(line?.Trim2));
    return a && b ? polylineLength3d([a, b]) : null;
  }
  return null;
}

const SI_PREFIX: Record<string, number> = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };

/** Metres / m² / m³ per model unit, from the project's IfcUnitAssignment (SI prefixes and conversion-based units such as feet). */
function modelUnits(api: WebIFC.IfcAPI, modelId: number): { length: number; area: number; volume: number } {
  const out = { length: 1, area: 1, volume: 1 };
  const projects = api.GetLineIDsWithType(modelId, WebIFC.IFCPROJECT);
  if (!projects.size()) return out;
  const assignment = ref(api.GetLine(modelId, projects.get(0))?.UnitsInContext);
  if (assignment === null) return out;
  const power: Record<string, [keyof typeof out, number]> = { LENGTHUNIT: ["length", 1], AREAUNIT: ["area", 2], VOLUMEUNIT: ["volume", 3] };
  const factor = (id: number, depth = 0): { kind: string; f: number } | null => {
    const u = api.GetLine(modelId, id);
    if (!u || depth > 3) return null;
    const kind = String(primitive(u.UnitType) ?? "");
    const type = api.GetLineType(modelId, id);
    if (type === WebIFC.IFCSIUNIT) {
      const p = primitive(u.Prefix);
      const base = typeof p === "string" ? (SI_PREFIX[p] ?? 1) : 1;
      return { kind, f: base ** (power[kind]?.[1] ?? 1) };
    }
    if (type === WebIFC.IFCCONVERSIONBASEDUNIT) {
      const m = api.GetLine(modelId, ref(u.ConversionFactor) ?? -1);
      const value = primitive(m?.ValueComponent);
      const inner = ref(m?.UnitComponent);
      const si = inner === null ? null : factor(inner, depth + 1);
      return typeof value === "number" && si ? { kind, f: value * si.f } : null;
    }
    return null;
  };
  for (const u of asArray(api.GetLine(modelId, assignment)?.Units)) {
    const id = ref(u);
    const r = id === null ? null : factor(id);
    const slot = r ? power[r.kind] : undefined;
    if (r && slot && Number.isFinite(r.f) && r.f > 0) out[slot[0]] = r.f;
  }
  return out;
}

/**
 * Openings per host GlobalId: [opening GlobalId, filling door/window GlobalId, solids], each solid
 * [profile area m², profile width m, profile height m, extrusion height m] (an opening that is not an
 * extrusion has no solids and is reported as unmeasured).
 */
function readOpenings(api: WebIFC.IfcAPI, modelId: number, metres: number): Record<string, [string, string | null, number[][]][]> {
  const guidOf = (id: number | null): string | null => {
    if (id === null) return null;
    const g = primitive(api.GetLine(modelId, id)?.GlobalId);
    return typeof g === "string" && g ? g : null;
  };
  const filler = new Map<number, number>();
  const fills = api.GetLineIDsWithType(modelId, WebIFC.IFCRELFILLSELEMENT);
  for (let i = 0; i < fills.size(); i++) {
    const rel = api.GetLine(modelId, fills.get(i));
    const o = ref(rel?.RelatingOpeningElement);
    const f = ref(rel?.RelatedBuildingElement);
    if (o !== null && f !== null) filler.set(o, f);
  }
  const out: Record<string, [string, string | null, number[][]][]> = {};
  const voids = api.GetLineIDsWithType(modelId, WebIFC.IFCRELVOIDSELEMENT);
  for (let i = 0; i < voids.size(); i++) {
    const rel = api.GetLine(modelId, voids.get(i));
    const host = guidOf(ref(rel?.RelatingBuildingElement));
    const openingId = ref(rel?.RelatedOpeningElement);
    const opening = guidOf(openingId);
    if (!host || !opening || openingId === null) continue;
    let solids: number[][] = [];
    try {
      solids = openingSolids(api, modelId, openingId, metres);
    } catch {
      solids = [];
    }
    (out[host] ??= []).push([opening, guidOf(filler.get(openingId) ?? null), solids]);
  }
  return out;
}

function openingSolids(api: WebIFC.IfcAPI, modelId: number, openingId: number, metres: number): number[][] {
  const shape = api.GetLine(modelId, ref(api.GetLine(modelId, openingId)?.Representation) ?? -1);
  const reps = asArray(shape?.Representations)
    .map((r) => api.GetLine(modelId, ref(r) ?? -1))
    .filter((r): r is Record<string, unknown> => !!r);
  const body = reps.filter((r) => primitive(r.RepresentationIdentifier) === "Body");
  const solids: number[][] = [];
  for (const rep of body.length ? body : reps)
    for (const item of asArray(rep.Items)) collectSolids(api, modelId, ref(item), metres, solids, 0);
  return solids;
}

function collectSolids(api: WebIFC.IfcAPI, modelId: number, id: number | null, scale: number, out: number[][], depth: number): void {
  if (id === null || depth > 6 || out.length > 50) return;
  const line = api.GetLine(modelId, id);
  if (!line) return;
  const type = api.GetLineType(modelId, id);
  if (type === WebIFC.IFCEXTRUDEDAREASOLID) {
    const profile = profileSize(api, modelId, ref(line.SweptArea));
    const d = primitive(line.Depth);
    if (!profile || typeof d !== "number") return;
    const dir = asArray(api.GetLine(modelId, ref(line.ExtrudedDirection) ?? -1)?.DirectionRatios).map((v) => Number(primitive(v)));
    const len = Math.hypot(...dir);
    const height = Math.abs(d) * (dir.length === 3 && len > 0 ? Math.abs(dir[2]!) / len : 1);
    const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
    out.push([r6(profile.area * scale * scale), r6(profile.bx * scale), r6(profile.by * scale), r6(height * scale)]);
  } else if (type === WebIFC.IFCMAPPEDITEM) {
    const map = api.GetLine(modelId, ref(line.MappingSource) ?? -1);
    const rep = api.GetLine(modelId, ref(map?.MappedRepresentation) ?? -1);
    const s = primitive(api.GetLine(modelId, ref(line.MappingTarget) ?? -1)?.Scale);
    const k = typeof s === "number" && s > 0 ? s : 1;
    for (const item of asArray(rep?.Items)) collectSolids(api, modelId, ref(item), scale * k, out, depth + 1);
  } else if (type === WebIFC.IFCBOOLEANCLIPPINGRESULT || type === WebIFC.IFCBOOLEANRESULT) {
    collectSolids(api, modelId, ref(line.FirstOperand), scale, out, depth + 1);
  }
}

/** Area and bounding box of a profile in its own axes (model units); null for unsupported profiles. */
function profileSize(api: WebIFC.IfcAPI, modelId: number, id: number | null): { area: number; bx: number; by: number } | null {
  if (id === null) return null;
  const p = api.GetLine(modelId, id);
  if (!p) return null;
  const type = api.GetLineType(modelId, id);
  const n = (v: unknown) => {
    const x = primitive(v);
    return typeof x === "number" ? x : NaN;
  };
  if (type === WebIFC.IFCRECTANGLEPROFILEDEF || type === WebIFC.IFCROUNDEDRECTANGLEPROFILEDEF) {
    const x = n(p.XDim);
    const y = n(p.YDim);
    return x > 0 && y > 0 ? { area: x * y, bx: x, by: y } : null;
  }
  if (type === WebIFC.IFCCIRCLEPROFILEDEF) {
    const r = n(p.Radius);
    return r > 0 ? { area: Math.PI * r * r, bx: 2 * r, by: 2 * r } : null;
  }
  if (type === WebIFC.IFCELLIPSEPROFILEDEF) {
    const a = n(p.SemiAxis1);
    const b = n(p.SemiAxis2);
    return a > 0 && b > 0 ? { area: Math.PI * a * b, bx: 2 * a, by: 2 * b } : null;
  }
  if (type === WebIFC.IFCARBITRARYCLOSEDPROFILEDEF || type === WebIFC.IFCARBITRARYPROFILEDEFWITHVOIDS) {
    const outer = curvePoints(api, modelId, ref(p.OuterCurve));
    if (outer.length < 3) return null;
    let area = shoelace(outer);
    for (const inner of asArray(p.InnerCurves)) area -= shoelace(curvePoints(api, modelId, ref(inner)));
    const xs = outer.map((q) => q[0]);
    const ys = outer.map((q) => q[1]);
    const bx = Math.max(...xs) - Math.min(...xs);
    const by = Math.max(...ys) - Math.min(...ys);
    return area > 0 && bx > 0 && by > 0 ? { area, bx, by } : null;
  }
  return null;
}

/** 2D points of an IfcPolyline or IfcIndexedPolyCurve (arc segments taken as their vertices). */
function curvePoints(api: WebIFC.IfcAPI, modelId: number, id: number | null): [number, number][] {
  if (id === null) return [];
  const c = api.GetLine(modelId, id);
  const type = api.GetLineType(modelId, id);
  const xy = (coords: unknown): [number, number] | null => {
    const a = asArray(coords).map((v) => primitive(v));
    return typeof a[0] === "number" && typeof a[1] === "number" ? [a[0], a[1]] : null;
  };
  let pts: [number, number][] = [];
  if (type === WebIFC.IFCPOLYLINE) {
    pts = asArray(c?.Points)
      .map((r) => xy(api.GetLine(modelId, ref(r) ?? -1)?.Coordinates))
      .filter((q): q is [number, number] => !!q);
  } else if (type === WebIFC.IFCINDEXEDPOLYCURVE) {
    const list = api.GetLine(modelId, ref(c?.Points) ?? -1);
    pts = asArray(list?.CoordList)
      .map(xy)
      .filter((q): q is [number, number] => !!q);
  }
  if (pts.length > 1 && pts[0]![0] === pts.at(-1)![0] && pts[0]![1] === pts.at(-1)![1]) pts.pop();
  return pts;
}

function shoelace(pts: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

type Line = Record<string, unknown> | null | undefined;

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v === null || v === undefined ? [] : [v];
}

/** Express id of an unresolved reference ({type: 5, value: id}). */
function ref(v: unknown): number | null {
  if (v && typeof v === "object" && (v as { type?: unknown }).type === 5) {
    const id = (v as { value?: unknown }).value;
    return typeof id === "number" ? id : null;
  }
  return null;
}

/** Value of a web-ifc primitive wrapper ({type, value} or a number class); undefined for entities and references. */
function primitive(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object") return round(v);
  const o = v as Record<string, unknown>;
  if ("expressID" in o) return undefined;
  if ("_representationValue" in o) return round(o._representationValue);
  if ("value" in o && o.type !== 5) return round(o.value);
  return undefined;
}

function round(v: unknown): unknown {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v;
}

const SKIP_KEYS = new Set(["expressID", "OwnerHistory", "GlobalId"]);

/** Own attributes of an entity that are values (references are skipped). */
function scalarAttributes(line: Line): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!line) return out;
  for (const [k, v] of Object.entries(line)) {
    if (SKIP_KEYS.has(k) || k === "type") continue;
    if (Array.isArray(v)) {
      const vals = v.map(primitive);
      if (vals.every((x) => x !== undefined)) out[k] = vals;
      continue;
    }
    const p = primitive(v);
    if (p !== undefined) out[k] = p;
  }
  return out;
}

/** A flattened (resolved) entity as plain data without ids, owner history or GlobalIds. */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  const p = primitive(v);
  if (p !== undefined) return p;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (SKIP_KEYS.has(k)) continue;
    out[k] = plain(val);
  }
  return out;
}

/** Property and quantity sets as {Name, props: {name: value}}: the order of properties in the file does not matter. */
function propertyDefinition(line: Line): unknown {
  if (!line) return null;
  const items = line.HasProperties ?? line.Quantities;
  if (Array.isArray(items)) {
    const props: Record<string, unknown> = {};
    for (const item of items as Record<string, unknown>[]) {
      const rest = plain(item) as Record<string, unknown>;
      const name = String(rest.Name);
      delete rest.Name;
      props[name] = rest;
    }
    return { Name: primitive(line.Name), props };
  }
  return plain(line);
}

/** Flat values of a property / quantity set (flattened line): ["Pset_X.Prop", value][]. */
function propertyValues(line: Line): [string, unknown][] {
  if (!line) return [];
  const items = line.HasProperties ?? line.Quantities;
  if (!Array.isArray(items)) return [];
  const setName = primitive(line.Name);
  const prefix = typeof setName === "string" && setName ? setName : "Pset";
  const out: [string, unknown][] = [];
  for (const item of items as Record<string, unknown>[]) {
    const name = primitive(item?.Name);
    if (typeof name !== "string" || !name) continue;
    const v = flatValue(item);
    if (v !== undefined && v !== null) out.push([`${prefix}.${name}`, v]);
  }
  return out;
}

const VALUE_KEYS = ["NominalValue", "LengthValue", "AreaValue", "VolumeValue", "CountValue", "WeightValue", "TimeValue"];

/** Value of one property or quantity (enumerations and lists joined, bounds as "lo–hi"). */
function flatValue(item: Record<string, unknown>): unknown {
  for (const k of VALUE_KEYS) {
    if (item[k] === null || item[k] === undefined) continue;
    const v = primitive(item[k]);
    if (v !== undefined && v !== null) return v;
  }
  for (const k of ["EnumerationValues", "ListValues"]) {
    if (!Array.isArray(item[k])) continue;
    const list = (item[k] as unknown[]).map(primitive).filter((x) => x !== undefined && x !== null);
    if (list.length) return list.join(", ");
  }
  const lo = primitive(item.LowerBoundValue);
  const hi = primitive(item.UpperBoundValue);
  if ((lo !== undefined && lo !== null) || (hi !== undefined && hi !== null)) return `${lo ?? ""}–${hi ?? ""}`;
  return undefined;
}

function sortedSets(sets: unknown[]): unknown[] {
  return sets
    .map((s) => [stableStringify(s), s] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map((x) => x[1]);
}

function stableStringify(v: unknown): string {
  if (v === undefined || v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`;
}

function hash(s: string): string {
  return createHash("sha256").update(s).digest("base64url").slice(0, 16);
}

/**
 * Applies consistentWinding to every geometry the importer reads, in web-ifc's own memory, so the
 * Fragments importer (geometry hashing, shells) only ever sees the repaired mesh.
 */
function repairWindingOnRead() {
  const proto = WebIFC.IfcAPI.prototype;
  const getGeometry = proto.GetGeometry;
  proto.GetGeometry = function (this: WebIFC.IfcAPI, modelID: number, geometryExpressID: number) {
    const geometry = getGeometry.call(this, modelID, geometryExpressID);
    const heap = this.wasmModule as { HEAPU32: Uint32Array; HEAPF32: Float32Array };
    const indexPtr = geometry.GetIndexData() / 4;
    const vertexPtr = geometry.GetVertexData() / 4;
    const index = heap.HEAPU32.subarray(indexPtr, indexPtr + geometry.GetIndexDataSize());
    const vertices = heap.HEAPF32.subarray(vertexPtr, vertexPtr + geometry.GetVertexDataSize());
    if (index.length && vertices.length) consistentWinding(vertices, index);
    return geometry;
  };
}

/**
 * Measures of the meshes the conversion streams (format 2 of meshQ, see meshQuantities): the same
 * numbers without tessellating the model a second time. Collected per element of the index's set
 * (building elements with a GlobalId and a Representation) with its triangle count, so the triangle
 * cap can be applied afterwards in express id order as meshQuantities does.
 */
class MeshMeasures {
  /** express id → [GlobalId, triangles, measure or null (no box)]. */
  readonly records = new Map<number, [string, number, MeasureEntry | null]>();
  /** Set when measuring failed: the index then gets no mesh quantities, as before. */
  failed: string | null = null;
  private metres: number | null = null;
  private readonly typeOk = new Map<number, boolean>();

  // Plain fields, no parameter properties: Node runs this file as .ts by stripping types only.
  private readonly api: WebIFC.IfcAPI;
  readonly modelId: number;

  constructor(api: WebIFC.IfcAPI, modelId: number) {
    this.api = api;
    this.modelId = modelId;
  }

  private eligibleType(type: number): boolean {
    let ok = this.typeOk.get(type);
    if (ok === undefined) {
      ok = this.api.IsIfcElement(type) && !NOT_ELEMENTS.has(this.api.GetNameFromTypeCode(type).toUpperCase());
      this.typeOk.set(type, ok);
    }
    return ok;
  }

  /** GlobalId and Representation of an element of the index's set, else null. */
  private element(eid: number): { guid: string; shape: number } | null {
    if (!this.eligibleType(this.api.GetLineType(this.modelId, eid))) return null;
    const line = this.api.GetLine(this.modelId, eid);
    const guid = primitive(line?.GlobalId);
    const shape = ref(line?.Representation);
    return typeof guid === "string" && guid && shape !== null ? { guid, shape } : null;
  }

  measure(mesh: WebIFC.FlatMesh): void {
    if (this.failed || this.records.has(mesh.expressID)) return;
    try {
      const el = this.element(mesh.expressID);
      if (!el) return;
      if (this.metres === null) {
        try {
          this.metres = modelUnits(this.api, this.modelId).length;
        } catch {
          this.metres = 1;
        }
      }
      const api = this.api;
      const list: MeshPiece[] = [];
      let triangles = 0;
      const n = mesh.geometries.size();
      for (let i = 0; i < n; i++) {
        const pg = mesh.geometries.get(i);
        const geometry = api.GetGeometry(this.modelId, pg.geometryExpressID);
        const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
        const index = api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize());
        list.push({ vertices, index, matrix: Array.from(pg.flatTransformation) });
        triangles += Math.floor(index.length / 3);
        // Frees the geometry in web-ifc's WebAssembly heap (4 GB cap): leaked, a big model (19M+ triangles) fails.
        geometry.delete();
      }
      const m = measureMesh(list);
      let entry: MeasureEntry | null = null;
      if (m.obb) {
        let axis: [number, "sweep" | "axis"] | null = null;
        try {
          axis = axisLength(api, this.modelId, el.shape, this.metres);
        } catch {
          /* an unreadable representation has no axis length */
        }
        entry = [m.volume, m.area, m.obb[0], m.obb[1], m.obb[2], axis ? axis[0] : null, axis ? axis[1] : null];
      }
      this.records.set(mesh.expressID, [el.guid, triangles, entry]);
    } catch (err) {
      this.failed = (err as Error).message ?? String(err);
    }
  }

  /** Elements of the index's set the conversion did not stream (classes it leaves out). */
  missing(): number[] {
    const out: number[] = [];
    for (const t of this.api.GetAllTypesOfModel(this.modelId)) {
      if (!this.eligibleType(t.typeID)) continue;
      const ids = this.api.GetLineIDsWithType(this.modelId, t.typeID);
      for (let i = 0; i < ids.size(); i++) {
        const eid = ids.get(i);
        if (!this.records.has(eid) && this.element(eid)) out.push(eid);
      }
    }
    return out;
  }
}

/** The measures of the last conversion in this worker (convert with `measure`). */
let measures: MeshMeasures | null = null;

/**
 * Elements web-ifc found no colour for (white) get their material's or type material's colour, else
 * a colour for their class (#168: Revit models converted by rvt-rs opened all grey). Elements with a
 * colour of their own keep it. With `measure`, every streamed mesh is also measured (MeshMeasures)
 * before the importer gets it, and elements of the index's set the importer leaves out are streamed
 * for their measures alone before the importer closes the model.
 */
function colourUnstyledOnRead(measure: boolean) {
  const proto = WebIFC.IfcAPI.prototype;
  const stream = proto.StreamMeshes;
  const dispose = proto.Dispose;
  const resolvers = new WeakMap<WebIFC.IfcAPI, Map<number, ReturnType<typeof elementColours>>>();
  const measured = new WeakMap<WebIFC.IfcAPI, MeshMeasures>();
  proto.StreamMeshes = function (this: WebIFC.IfcAPI, modelID: number, ids: number[], meshCallback: (mesh: WebIFC.FlatMesh, index: number, total: number) => void, applyLinearScalingFactor?: boolean) {
    let perApi = resolvers.get(this);
    if (!perApi) resolvers.set(this, (perApi = new Map()));
    let colours = perApi.get(modelID);
    if (!colours) {
      const api = this;
      const reader: IfcLineReader = {
        idsOfType: (name) => {
          const code = (WebIFC as unknown as Record<string, number>)[name];
          if (typeof code !== "number") return [];
          const v = api.GetLineIDsWithType(modelID, code);
          const out: number[] = [];
          for (let i = 0; i < v.size(); i++) out.push(v.get(i));
          return out;
        },
        line: (id) => {
          try {
            return api.GetLine(modelID, id) as Record<string, unknown>;
          } catch {
            return null;
          }
        },
        typeName: (id) => api.GetNameFromTypeCode(api.GetLineType(modelID, id)).toUpperCase(),
      };
      perApi.set(modelID, (colours = elementColours(reader)));
    }
    let meter: MeshMeasures | undefined;
    if (measure) {
      meter = measured.get(this);
      if (!meter) {
        measured.set(this, (meter = new MeshMeasures(this, modelID)));
        measures = meter;
      }
    }
    const resolver = colours;
    return stream.call(this, modelID, ids, (mesh, index, total) => {
      meter?.measure(mesh);
      const count = mesh.geometries.size();
      let unstyled = count > 0;
      for (let i = 0; i < count && unstyled; i++) unstyled = isUnstyledColour(mesh.geometries.get(i).color);
      const colour = unstyled ? resolver.colourOf(mesh.expressID) : null;
      if (!colour) return meshCallback(mesh, index, total);
      const [x, y, z, w] = colour;
      const recoloured = {
        expressID: mesh.expressID,
        geometries: {
          size: () => count,
          get: (i: number) => ({ ...mesh.geometries.get(i), color: { x, y, z, w } }),
        },
      } as unknown as WebIFC.FlatMesh;
      return meshCallback(recoloured, index, total);
    }, applyLinearScalingFactor);
  };
  if (measure)
    proto.Dispose = function (this: WebIFC.IfcAPI) {
      const meter = measured.get(this);
      if (meter && !meter.failed) {
        try {
          const rest = meter.missing();
          if (rest.length) stream.call(this, meter.modelId, rest, (mesh) => meter.measure(mesh), true);
        } catch (err) {
          meter.failed = (err as Error).message ?? String(err);
        }
      }
      return dispose.call(this);
    };
}

/**
 * How the viewer file is stored: raw Fragments (the browser skips inflating it) compressed once with
 * brotli (quality 6, 16 MB window). Served as is with Content-Encoding: br. Measured on a 391 MB Revit
 * IFC: 29.3 MB deflated before, 12.1 MB now; reading in the browser 1.6 s → 0.7 s.
 */
const VIEWER_BROTLI_QUALITY = 6;

async function convert(outputPath: string, measure: boolean): Promise<{ encoding: "br"; size: number }> {
  repairWindingOnRead();
  colourUnstyledOnRead(measure);
  const importer = new IfcImporter();
  importer.wasm = { path: wasmDir, absolute: true };
  // web-ifc draws every circle / arc with CIRCLE_SEGMENTS straight pieces (default 12): round eaves
  // then show as polygons and pre-faceted members behind them poke through (see queue.ts).
  importer.webIfcSettings = { ...importer.webIfcSettings, CIRCLE_SEGMENTS: circleSegments ?? 12 };
  const fd = openSync(inputPath, "r");
  try {
    const read = reader(fd);
    let last = -1;
    const bytes = await importer.process({
      readFromCallback: true,
      readCallback: (offset: number) => read(offset),
      raw: true,
      progressCallback: (p: number) => {
        const pct = Math.floor(p * 100);
        if (pct !== last && pct % 10 === 0) {
          last = pct;
          parentPort?.postMessage({ type: "progress", pct });
        }
      },
    });
    writeFileSync(
      outputPath,
      brotliCompressSync(bytes, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: VIEWER_BROTLI_QUALITY,
          [zlibConstants.BROTLI_PARAM_LGWIN]: 24,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
        },
      }),
    );
    return { encoding: "br", size: bytes.length };
  } finally {
    closeSync(fd);
  }
}

/**
 * Adds the conversion's measures to the index written by buildIndex (external meshes): meshQ for the
 * elements in `lacking`, measure for all, the triangle cap applied in express id order. The index
 * is compact JSON ending in "}": the fields are appended, nothing is parsed again.
 */
function mergeMeasures(path: string, lacking: Iterable<number>): void {
  if (!measures || measures.failed) {
    if (measures?.failed) console.warn(`ifc-worker: mesh quantities skipped: ${measures.failed}`);
    return;
  }
  const short = new Set(lacking);
  const meshQ: Record<string, [number | null, number | null]> = {};
  const measure: Record<string, MeasureEntry> = {};
  let triangles = 0;
  for (const eid of [...measures.records.keys()].sort((a, b) => a - b)) {
    if (triangles > MESH_QUANTITY_MAX_TRIANGLES) break;
    const [guid, tri, entry] = measures.records.get(eid)!;
    triangles += tri;
    if (!entry) continue;
    if (short.has(eid)) meshQ[guid] = [entry[0], entry[1]];
    measure[guid] = entry;
  }
  const fd = openSync(path, "r");
  let size: number;
  let lastByte: number;
  try {
    size = fstatSync(fd).size;
    const b = Buffer.alloc(1);
    readSync(fd, b, 0, 1, size - 1);
    lastByte = b[0]!;
  } finally {
    closeSync(fd);
  }
  if (lastByte !== 0x7d) throw new Error("index file does not end in }");
  truncateSync(path, size - 1);
  appendFileSync(path, `,"meshQV":${MESH_QUANTITIES_FORMAT},"meshQ":${JSON.stringify(meshQ)},"measure":${JSON.stringify(measure)}}`);
}

/** The parent's answer for a "convert" worker: the elements lacking quantities, or no index. */
function lackingFromParent(): Promise<number[] | null> {
  return new Promise((resolve) => {
    const onMessage = (msg: { type: string; lacking?: number[] }) => {
      if (msg.type === "lacking") {
        parentPort?.off("message", onMessage);
        resolve(msg.lacking ?? []);
      } else if (msg.type === "no-index") {
        parentPort?.off("message", onMessage);
        resolve(null);
      }
    };
    parentPort?.on("message", onMessage);
  });
}

/** Text of anything thrown, handed to the queue as a string. A WebAssembly RuntimeError keeps its type (jobs/errors.ts recognises it); a WebAssembly.Exception is not an Error, its String() is "[object WebAssembly.Exception]". */
function thrownMessage(err: unknown): string {
  return err instanceof Error ? (err.name === "RuntimeError" ? `RuntimeError: ${err.message}` : err.message) : String(err);
}

try {
  if (role === "convert") {
    // The viewer file; with an index alongside, its mesh quantities from this conversion.
    const viewer = await convert(outputPath!, !!indexPath);
    let indexError: string | undefined;
    if (indexPath) {
      const lacking = await lackingFromParent();
      try {
        if (lacking) mergeMeasures(indexPath, lacking);
      } catch (err) {
        indexError = thrownMessage(err);
      }
    }
    parentPort?.postMessage({ type: "done", viewer, indexError });
  } else {
    const summary = await summarize();
    // With a viewer file to build, the mesh quantities come from its conversion (no second tessellation).
    const external = role === "index" || !!outputPath;
    let index: { elementCount: number } | { error: string } | null = null;
    let lacking: number[] | null = null;
    if (indexPath) {
      try {
        const built = await buildIndex(indexPath, external ? "external" : "measure");
        index = { elementCount: built.elementCount };
        lacking = built.lacking;
      } catch (err) {
        // The viewer derivative is still useful without the comparison index.
        index = { error: thrownMessage(err) };
      }
    }
    let viewer: { encoding: "br"; size: number } | undefined;
    if (role === "all" && outputPath) {
      viewer = await convert(outputPath, lacking !== null);
      if (lacking !== null) {
        try {
          mergeMeasures(indexPath!, lacking);
        } catch (err) {
          index = { error: thrownMessage(err) };
        }
      }
    }
    parentPort?.postMessage({ type: "done", summary, index, lacking, viewer });
  }
} catch (err) {
  parentPort?.postMessage({ type: "error", message: thrownMessage(err) });
}
