import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { BackupSettings } from "../../src/features/admin/pages/AdminStorageBackups";
import { AdminStorageSection } from "../../src/features/admin/pages/AdminStorage";
import { formatLimit, writePortable, backupRequest, quotaBytes, snapshotTime, backupOverdue, capacityLevel } from "../../src/features/admin/storage";
import type { BackupStatus } from "../../src/shared/api/api-storage";

const id = "20261223T033059Z";
const GiB = 2 ** 30;

describe("project quotas", () => {
  it("accepts either Vietnamese or English decimal syntax and rounds to whole bytes", () => {
    expect(quotaBytes(" 1,5 ")).toBe(GiB * 1.5);
    expect(quotaBytes("0.1")).toBe(107374182);
    for (const bad of ["", "0", "-1", "1e3", "0x10", "1,1.0", "9000000", "0.00000000001"]) {
      expect(quotaBytes(bad)).toBeUndefined();
    }
  });
  it("warns at 80%, marks critical at 95% and distinguishes full and unlimited", () => {
    expect(capacityLevel(79, 100)).toBe("ok");
    expect(capacityLevel(80, 100)).toBe("warn");
    expect(capacityLevel(95, 100)).toBe("danger");
    expect(capacityLevel(102, 100)).toBe("full");
    expect(capacityLevel(102, null)).toBe("unlimited");
  });
});

describe("managed backups", () => {
  it("interprets UTC IDs consistently and warns only after 30 hours", () => {
    const when = Date.UTC(2026, 11, 23, 3, 30, 59);
    expect(snapshotTime(id)).toBe(when);
    expect(backupOverdue(id, when + 30 * 3600_000)).toBe(false);
    expect(backupOverdue(id, when + 30 * 3600_000 + 1)).toBe(true);
    expect(backupOverdue(undefined, when)).toBe(true);
    expect(backupOverdue("invalid", when)).toBe(true);
  });
  it("requires the exact ID to submit an isolated recovery request", () => {
    expect(backupRequest("snapshot", null)).toEqual({ action: "snapshot", snapshot: null });
    expect(backupRequest("verify", id)).toEqual({ action: "verify", snapshot: id });
    expect(backupRequest("restore", id, id)).toEqual({ action: "restore", snapshot: id, confirm: id });
    expect(backupRequest("restore", id, id + " ")).toBeNull();
    expect(backupRequest("restore", id)).toBeNull();
    expect(backupRequest("restore", null)).toBeNull();
    expect(backupRequest("verify", null)).toBeNull();
    expect(backupRequest("restore", "bad", "bad")).toBeNull();
  });
});

const data: BackupStatus = {
  enabled: true, driver: "s3", updatedAt: Math.floor(Date.now() / 1000),
  totalBytes: 100 * GiB, freeBytes: 2 * GiB, stale: false, offsite: false, portable: null, offsiteAt: null,
  snapshots: [{ id, dbBytes: 10, fileBytes: GiB, verified: true, restored: false }],
  job: null,
};

function render(overrides: Partial<BackupStatus>) {
  const client = new QueryClient();
  client.setQueryData(["admin", "storage", "projects"], {
    projects: [{ id: "p1", name: "DA01", versions: 4, bytes: GiB * 2, limitBytes: GiB * 2 }],
  });
  client.setQueryData(["admin", "storage", "backups"], { ...data, ...overrides });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(AdminStorageSection)));
}

describe("storage administration", () => {
  it("shows projects, disk warnings, snapshots and the verified offsite state in Vietnamese", async () => {
    await setLanguage("vi", { persist: false });
    try {
      const html = render({});
      expect(html).toContain("DA01");
      expect(html).toContain("Đã hết hạn mức");
      expect(html).toContain("Ổ đĩa sắp đầy");
      expect(html).toContain("Chưa xác minh");
      expect(html).toContain("Sao lưu ngay");
      expect(html).toContain(id);
      expect(render({ offsite: true })).toContain("Đã xác minh bản sao ngoài máy chủ");
    } finally {
      await setLanguage("tr", { persist: false });
    }
  });
  it("keeps quota management available without a worker, disables writes for stale data and blocks duplicate restores", async () => {
    await setLanguage("en", { persist: false });
    try {
      const disabled = render({ enabled: false, snapshots: [] });
      expect(disabled).toContain("DA01");
      expect(disabled).not.toContain("Back up now");
      expect(render({ stale: true })).toMatch(/<button[^>]+disabled=""[^>]*>Back up now/);
      expect(render({ snapshots: [{ ...data.snapshots[0], restored: true }] })).toMatch(/<button[^>]+disabled=""[^>]*>Restore copy/);
      expect(render({ job: { id: "q", action: "verify", state: "queued", snapshot: id } })).toMatch(/<button[^>]+disabled=""[^>]*>Back up now/);
    } finally {
      await setLanguage("tr", { persist: false });
    }
  });
});

describe("encrypted backup downloads", () => {
  it("streams only complete backups and aborts a partial download before committing", async () => {
    const events: string[] = [];
    function target() {
      return new WritableStream<Uint8Array>({
        write: chunk => { events.push(String(chunk.length)); },
        close: () => { events.push("saved"); },
        abort: () => { events.push("aborted"); },
      });
    }
    await writePortable(new Response("test"), 4, target());
    expect(events).toEqual(["4", "saved"]);
    await expect(writePortable(new Response("test"), 5, target())).rejects.toThrow();
    expect(events.at(-1)).toBe("aborted");
    await expect(writePortable(new Response("test"), 3, target())).rejects.toThrow();
    expect(events.at(-1)).toBe("aborted");
    await expect(writePortable(new Response("error", { status: 403 }), 5, target())).rejects.toThrow();
    expect(events.at(-1)).toBe("aborted");
  });
});

it("round trips current limits without exposing binary rounding noise in the editor", () => {
  expect(formatLimit(107374182)).toMatch(/^0[,.]1$/);
  for (const n of [1, 10, 98765432, GiB, GiB * 12.5, 2 ** 52 - 1]) {
    expect(quotaBytes(formatLimit(n))).toBe(n);
  }
});

it("shows the automatic destination instructions and warns when the available encrypted copy is older", async () => {
  await setLanguage("vi", { persist: false });
  try {
    const last = "20261221T033059Z";
    const html = renderToStaticMarkup(createElement(BackupSettings, {
      data: { ...data, portable: { id: last, bytes: 40, sha256: "a".repeat(64) } },
      onClose: () => {},
    }));
    expect(html).toContain("NNI-CDE Backup");
    expect(html).toContain("Bản mã hóa này cũ hơn");
    expect(html).toContain("/api/v1/admin/storage/portable/" + last);
    expect(html).toContain("nni-" + last + ".tar.age");
    expect(html).toContain("a".repeat(64));
  } finally {
    await setLanguage("tr", { persist: false });
  }
});
