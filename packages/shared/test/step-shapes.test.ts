import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { StepLines, StepShapeHasher } from "../src/viewers/step-shapes.js";

const enc = new TextEncoder();
function file(text: string, chunk = 7) {
  const bytes = enc.encode(text);
  const read = (offset: number, size: number) => bytes.subarray(offset, Math.min(bytes.length, offset + size));
  const lines = StepLines.scan(read, 200, chunk);
  return { lines, hasher: new StepShapeHasher(lines, (b) => createHash("sha256").update(b).digest("base64url").slice(0, 16)) };
}
const dec = new TextDecoder();

const A = `ISO-10303-21;
HEADER;
FILE_NAME('a;b.ifc','2026',('x'),(''),'','','');
ENDSEC;
/* exporter comment; with #9=IFCWALL(); inside */
DATA;
#1=IFCCARTESIANPOINT((0.,1.5,-2.E-3));
#2=IFCPOLYLINE((#1,#3));
#3=IFCCARTESIANPOINT((1.,0.,0.));
#10=IFCSHAPEREPRESENTATION(#11,'Body','Brep',(#2));
#11=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,$,$);
#20=IFCPROPERTYSINGLEVALUE('Note;1',$,IFCTEXT('it''s; #5'),$);
ENDSEC;
END-ISO-10303-21;`;

describe("STEP shape fingerprints", () => {
  it("finds each entity's text across chunks, skipping strings and comments", () => {
    const { lines } = file(A);
    expect(dec.decode(lines.text(1)!)).toBe("IFCCARTESIANPOINT((0.,1.5,-2.E-3))");
    expect(dec.decode(lines.text(20)!)).toBe("IFCPROPERTYSINGLEVALUE('Note;1',$,IFCTEXT('it''s; #5'),$)");
    expect(lines.text(9)).toBeNull();
    expect(lines.text(4)).toBeNull();
  });

  it("is the same for a re-export with other express ids, number formatting and spacing", () => {
    const B = `ISO-10303-21;
DATA;
#101=IFCCARTESIANPOINT((0.0, 1.50, -0.002));
#102=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.00001,$,$);
#103=IFCCARTESIANPOINT((1.0,0.0,0.0000000001));
#104=IFCPOLYLINE((#101,
  #103));
#110=IFCSHAPEREPRESENTATION(#102,'Body','Brep',(#104));
ENDSEC;`;
    const a = file(A).hasher.shape(10);
    const b = file(B).hasher.shape(110);
    expect(a).toHaveLength(16);
    expect(b).toBe(a);
  });

  it("changes when a coordinate, a string or the structure changes", () => {
    const base = file(A).hasher.shape(10);
    expect(file(A.replace("#3=IFCCARTESIANPOINT((1.,", "#3=IFCCARTESIANPOINT((1.001,")).hasher.shape(10)).not.toBe(base);
    expect(file(A.replace("'Body'", "'Axis'")).hasher.shape(10)).not.toBe(base);
    expect(file(A.replace("(#1,#3)", "(#3,#1)")).hasher.shape(10)).not.toBe(base);
    expect(file(A.replace("IFCPOLYLINE", "IFCPOLYLOOP")).hasher.shape(10)).not.toBe(base);
  });

  it("gives an empty fingerprint for a missing entity", () => {
    expect(file(A).hasher.shape(99)).toBe("");
  });
});
