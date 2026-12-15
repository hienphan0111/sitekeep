/**
 * Model Görüntüleyici's tabs "IFC (OpenBIM)" / "Autodesk" (features/coordination/model-motor.ts): which tab opens,
 * the address of a tab, the old Autodesk Viewer address, the remembered choice, keeping the hidden tab's viewer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEEP_HIDDEN_MS,
  KEEP_MAX_TRIANGLES,
  keepHiddenViewer,
  autodeskViewerRedirect,
  chooseMotor,
  modelViewerPath,
  motorSearch,
  motorStorageKey,
  readRememberedMotor,
  rememberMotor,
} from "../../src/features/coordination/model-motor";
import { legacyRedirect, placeOf } from "../../src/app/navigation/routes-table";

const q = (s: string) => new URLSearchParams(s);

describe("which tab opens", () => {
  it("is always IFC without the Autodesk Viewer module (Community)", () => {
    expect(chooseMotor(q("motor=autodesk&urn=dXJuOmE"), "autodesk", false)).toBe("ifc");
  });

  it("follows ?motor= first", () => {
    expect(chooseMotor(q("motor=autodesk"), "ifc", true)).toBe("autodesk");
    expect(chooseMotor(q("motor=ifc&urn=dXJuOmE"), "autodesk", true)).toBe("ifc");
  });

  it("an address of one viewer opens that tab, whatever was chosen last", () => {
    // Links in e-mails, issues and the file drawer: an IFC version, an issue viewpoint, a clash.
    expect(chooseMotor(q("v=1,2&issue=x"), "autodesk", true)).toBe("ifc");
    expect(chooseMotor(q("clash=c&ct=t"), "autodesk", true)).toBe("ifc");
    // An ACC file.
    expect(chooseMotor(q("urn=dXJuOmE&name=a.rvt"), "ifc", true)).toBe("autodesk");
    // A file version from Dokümanlar ("Autodesk'te aç") belongs to the Autodesk tab.
    expect(chooseMotor(q("file=f1&version=v1"), "ifc", true)).toBe("autodesk");
  });

  it("else the remembered tab, else IFC; an unknown value is ignored", () => {
    expect(chooseMotor(q(""), "autodesk", true)).toBe("autodesk");
    expect(chooseMotor(q(""), null, true)).toBe("ifc");
    expect(chooseMotor(q("motor=webgl"), "bogus", true)).toBe("ifc");
  });
});

describe("addresses", () => {
  it("switching tabs keeps each tab's own parameters", () => {
    expect(motorSearch(q("v=1&urn=dXJuOmE"), "autodesk")).toBe("?v=1&urn=dXJuOmE&motor=autodesk");
    expect(motorSearch(q("motor=autodesk&urn=dXJuOmE"), "ifc")).toBe("?motor=ifc&urn=dXJuOmE");
  });

  it("modelViewerPath (SDK) builds the tab's address and leaves empty values out", () => {
    expect(modelViewerPath("p1", "autodesk", { urn: "dXJuOmE", name: "a b.rvt", region: null, version: undefined })).toBe(
      "/projects/p1/viewer?motor=autodesk&urn=dXJuOmE&name=a+b.rvt",
    );
    expect(modelViewerPath("p1", "ifc", { motor: "autodesk" })).toBe("/projects/p1/viewer?motor=ifc");
  });

  it("the old Autodesk Viewer page redirects to the Autodesk tab with the file", () => {
    expect(autodeskViewerRedirect("")).toBe("viewer?motor=autodesk");
    expect(autodeskViewerRedirect("?urn=dXJuOmE&region=EMEA&motor=ifc")).toBe("viewer?motor=autodesk&urn=dXJuOmE&region=EMEA");
    expect(legacyRedirect("autodesk-viewer", "?urn=dXJuOmE")).toBe("viewer?motor=autodesk&urn=dXJuOmE");
    expect(placeOf("autodesk-viewer")).toEqual({ nav: "model", modelTab: "viewer" });
    expect(placeOf("viewer", "?motor=autodesk")).toEqual({ nav: "model", modelTab: "viewer" });
  });
});

describe("remembered choice", () => {
  const store = new Map<string, string>();
  const memory = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", memory);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is kept per person", () => {
    rememberMotor("u1", "autodesk");
    expect(store.get(motorStorageKey("u1"))).toBe("autodesk");
    expect(readRememberedMotor("u1")).toBe("autodesk");
    expect(readRememberedMotor("u2")).toBeNull();
    expect(readRememberedMotor(undefined)).toBeNull();
  });

  it("ignores a broken value and blocked storage", () => {
    store.set(motorStorageKey("u1"), "webgl");
    expect(readRememberedMotor("u1")).toBeNull();
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => rememberMotor("u1", "ifc")).not.toThrow();
    expect(readRememberedMotor("u1")).toBeNull();
  });
});

describe("keeping the hidden tab's viewer", () => {
  const base = { phone: false, hiddenForMs: 1000, triangles: 11_433_518, heap: { used: 200e6, limit: 4e9 } };

  it("keeps it on a desktop, also the dense T1 KMO model (11.4 M triangles)", () => {
    expect(keepHiddenViewer(base)).toEqual({ keep: true });
    expect(keepHiddenViewer({ ...base, triangles: null, heap: null })).toEqual({ keep: true });
  });

  it("lets it go on a phone, after ten minutes unused, for a very large model, on memory pressure or a lost context", () => {
    expect(keepHiddenViewer({ ...base, phone: true })).toEqual({ keep: false, reason: "phone" });
    expect(keepHiddenViewer({ ...base, hiddenForMs: KEEP_HIDDEN_MS - 1 })).toEqual({ keep: true });
    expect(keepHiddenViewer({ ...base, hiddenForMs: KEEP_HIDDEN_MS })).toEqual({ keep: false, reason: "unused" });
    expect(keepHiddenViewer({ ...base, triangles: KEEP_MAX_TRIANGLES + 1 })).toEqual({ keep: false, reason: "large" });
    expect(keepHiddenViewer({ ...base, heap: { used: 3.2e9, limit: 4e9 } })).toEqual({ keep: false, reason: "memory" });
    expect(keepHiddenViewer({ ...base, contextLost: true })).toEqual({ keep: false, reason: "context-lost" });
  });

  it("takes a shorter time limit (the browser tests' hook)", () => {
    expect(keepHiddenViewer({ ...base, hiddenForMs: 600 }, 500)).toEqual({ keep: false, reason: "unused" });
  });
});
