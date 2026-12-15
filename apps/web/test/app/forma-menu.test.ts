/**
 * Forma Eşitleme in the project menu: project administrators see it whenever Connect is on, with or without an ACC
 * connection (it is where the connection is set up); other members never do; a project may still hide it.
 */
import { afterAll, describe, expect, it } from "vitest";
import { bundledModules } from "virtual:sitekeep-modules";
import * as modules from "../../src/app/modules";
import { navEntryVisible, projectNavItems } from "../../src/app/navigation";

const all = bundledModules.map((m) => m.id);
const hasConnect = all.includes("connect");

describe("Forma Eşitleme in the project menu", () => {
  afterAll(() => modules.enableModules(all));

  it.skipIf(!hasConnect)("is an entry while Connect is on, and gone without it", () => {
    modules.enableModules(all);
    expect(projectNavItems().some((i) => i.to === "forma-esitleme")).toBe(true);
    modules.enableModules(all.filter((id) => id !== "connect"));
    expect(projectNavItems().some((i) => i.to === "forma-esitleme")).toBe(false);
  });

  it("shows to project administrators without any connection; never to members", () => {
    const forma = { to: "forma-esitleme", labelKey: "projectNav.items.formaEsitleme", icon: "link", adminOnly: true } as never;
    expect(navEntryVisible(forma, { isProjectAdmin: true, isSystemAdmin: false, hidden: [] })).toBe(true);
    expect(navEntryVisible(forma, { isProjectAdmin: false, isSystemAdmin: false, hidden: [] })).toBe(false);
    expect(navEntryVisible(forma, { isProjectAdmin: false, isSystemAdmin: true, hidden: [] })).toBe(false);
    expect(navEntryVisible(forma, { isProjectAdmin: true, isSystemAdmin: false, hidden: ["forma-esitleme"] })).toBe(false);
  });

  it("keeps system-admin entries for system administrators", () => {
    const sys = { to: "sistem-durumu", labelKey: "projectNav.items.formaEsitleme", icon: "link", systemAdmin: true } as never;
    expect(navEntryVisible(sys, { isProjectAdmin: true, isSystemAdmin: false, hidden: [] })).toBe(false);
    expect(navEntryVisible(sys, { isProjectAdmin: false, isSystemAdmin: true, hidden: [] })).toBe(true);
  });
});
