import { describe, expect, it } from "vitest";
import { comparisonTarget, switchComparison, showOnlyRevision } from "../../src/features/coordination/comparison-view";

describe("3D revision comparison", () => {
  it("keeps both revisions in a shared frame and never duplicates an already loaded model", () => {
    const query = new URLSearchParams("v=new,other&cmp=old,new&focusChange=element&changeKind=added");
    const before = switchComparison(query, "before");
    expect(before.get("v")).toBe("new,other,old");
    expect(before.get("compareView")).toBe("before");
    expect(before.has("focusChange")).toBe(false);
    expect(before.has("changeKind")).toBe(false);
    const overlay = switchComparison(before, "overlay");
    expect(overlay.get("v")).toBe("new,other,old");
    expect(overlay.get("ghost")).toBe("1");
    expect(overlay.has("compareView")).toBe(false);
    const alone = switchComparison(overlay, "overlay", false);
    expect(alone.get("v")).toBe("new,other");
    expect(alone.has("ghost")).toBe(false);
  });

  it("chooses the exact version of a change and rejects a mismatched link", () => {
    const result = { added: ["new-id"], changed: ["both"], removed: ["old-id"] };
    expect(comparisonTarget(result, "overlay", "old-id", "removed")).toBe("before");
    expect(comparisonTarget(result, "overlay", "new-id", "added")).toBe("after");
    expect(comparisonTarget(result, "overlay", "both", "changed")).toBe("after");
    expect(comparisonTarget(result, "before", "both", "changed")).toBe("before");
    expect(comparisonTarget(result, "overlay", "old-id", "added")).toBeNull();
    expect(comparisonTarget(result, "overlay", "old-id", "other")).toBeNull();
    expect(comparisonTarget(result, "overlay", "missing", "removed")).toBeNull();
  });

  it("keeps the opposite revision out of the scene even when a viewer tool shows all items", async () => {
    const other = {
      object: { visible: true },
      getItemsByVisibility: async () => [1],
      setVisible: async () => {},
    };
    const restore = await showOnlyRevision(other);
    expect(other.object.visible).toBe(false);
    await restore();
    expect(other.object.visible).toBe(true);

    other.object.visible = false;
    await (await showOnlyRevision(other))();
    expect(other.object.visible).toBe(false);
  });

  it("restores prior element visibility on returning to the overlay", async () => {
    function model(ids: number[]) {
      const visible = new Set(ids);
      return {
        object: { visible: true },
        visible,
        getItemsByVisibility: async () => [...visible],
        async setVisible(items: number[], show: boolean) {
          for (const id of items) {
            if (show) visible.add(id);
            else visible.delete(id);
          }
        },
      };
    }
    const old = model([5, 7]), fresh = model([1, 2]);
    const undo = await showOnlyRevision(fresh);
    expect([...old.visible]).toEqual([5, 7]);
    expect([...fresh.visible]).toEqual([]);
    await undo();
    expect([...fresh.visible]).toEqual([1, 2]);
  });
});
