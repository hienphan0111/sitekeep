import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { BackupSettings } from "../../src/features/admin/pages/AdminStorageBackups";
import { AdminStorageSection } from "../../src/features/admin/pages/AdminStorage";
import { retentionDays, retentionPreview, retentionRequest, formatLimit, writePortable, backupRequest, quotaBytes, snapshotTime, backupOverdue, capacityLevel } from "../../src/features/admin/storage";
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
  job: null, retention: null,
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

describe("VPS backup retention", () => {
  it("accepts only whole days from 1 through 3650 and never turns invalid input into unlimited retention", () => {
    expect(retentionDays(" 1 ")).toBe(1);
    expect(retentionDays("3650")).toBe(3650);
    for (const value of ["", "0", "3651", "-1", "1.5", "12,5", "3e2", "0x10", "1 0"]) {
      expect(retentionDays(value)).toBeUndefined();
    }
  });

  it("requires confirmation for enabling or shortening and submits the expected previous policy", () => {
    expect(retentionRequest(30, null, false)).toBeNull();
    expect(retentionRequest(30, null, true)).toEqual({ days: 30, previousDays: null, confirm: true });
    expect(retentionRequest(7, 30, false)).toBeNull();
    expect(retentionRequest(7, 30, true)).toEqual({ days: 7, previousDays: 30, confirm: true });
    expect(retentionRequest(60, 30, false)).toEqual({ days: 60, previousDays: 30, confirm: false });
    expect(retentionRequest(null, 60, false)).toEqual({ days: null, previousDays: 60, confirm: false });
    expect(retentionRequest(30, 30, true)).toBeNull();
    expect(retentionRequest(undefined, 30, true)).toBeNull();
    expect(retentionRequest(0, 30, true)).toBeNull();
  });

  it("previews visible candidates by UTC age, protecting the newest three and isolated restores", () => {
    const copies = ["20", "19", "17", "23", "22", "18", "21"].map(day => ({
      ...data.snapshots[0], id: "202612" + day + "T033059Z", restored: day === "18",
    }));
    const now = snapshotTime("20261225T033059Z") / 1000;
    expect(retentionPreview(copies, 1, now)).toEqual({ eligible: 3, cutoff: now - 86400 });
    expect(retentionPreview(copies, 5, now)).toEqual({ eligible: 2, cutoff: now - 5 * 86400 });
    expect(retentionPreview(copies, 8, now).eligible).toBe(0);
    expect(retentionPreview(copies.slice(0, 3), 1, now).eligible).toBe(0);
    expect(retentionPreview([], 1, now).eligible).toBe(0);
  });

  it("shows the active policy and last run, Windows key instructions, and prevents edits for stale or unsupported workers", async () => {
    await setLanguage("vi", { persist: false });
    const retention = { days: 90, lastRun: 1800000000, removed: 4, failed: false };
    try {
      const settings = (overrides: Partial<BackupStatus>) => renderToStaticMarkup(createElement(
        QueryClientProvider, { client: new QueryClient() },
        createElement(BackupSettings, { data: { ...data, retention, ...overrides }, onClose() {} }),
      ));
      const html = settings({});
      expect(html).toContain("90");
      expect(html).toContain("ít nhất 3 bản");
      expect(html).toContain("đã xóa 4");
      expect(html).toContain("Xuất khóa dự phòng");
      expect(html).toContain("Kiểm tra khóa");
      expect(html).toContain("Không gửi khóa");
      expect(settings({ stale: true })).toMatch(/<input[^>]+disabled=""[^>]*>/);
      expect(settings({ retention: null })).toContain("chưa hỗ trợ");
      expect(settings({ retention: { ...retention, failed: true } })).toContain("không thành công");
      expect(settings({ retention: { ...retention, days: null } })).toContain("Giữ tất cả");
    } finally {
      await setLanguage("tr", { persist: false });
    }
  });
});
