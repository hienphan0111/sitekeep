import type { Page, Route } from "@playwright/test";
import { test, expect, runState } from "../support/fixtures";
import { needsModules } from "../support/modules";
import { uploadProjectFile } from "../support/seed-files";

needsModules("autodesk-viewer", "connect");

/**
 * Model Görüntüleyici → Autodesk tab (Enterprise module, docs/modules/autodesk-viewer.md). As on the IFC tab, the
 * project's models are listed on the left (Dokümanlar's Revit and other Autodesk files, each with its state in ACC)
 * and open on the right; "Autodesk'te aç" in Dokümanlar still leads here. No ACC tree, and no one signs in to
 * Autodesk. The e2e server runs without an APS app (launch.mjs), so the first test checks the real "not configured"
 * state and the real list. The others answer the module's API in the browser (the project's ACC connection, the
 * list, a file version in ACC) and stand in for the viewer frame, so nothing reaches Autodesk.
 * E2E_SHOTS=<dir> saves screenshots of the tab (list with a model open, phone sheet).
 */

const SHOTS = process.env.E2E_SHOTS;
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const URN = "dXJuOmFkc2sud2lwcHJvZDpmcy5maWxlOnZmLmlzdD92ZXJzaW9uPTM";

/** A stand-in for the viewer frame: answers "ready", shows what it was asked to open, answers "loaded". */
const FRAME = `<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:linear-gradient(#e8edf3,#c9d3df);font:13px system-ui;color:#556"><p id="last">frame</p><script>
  const post = (m) => parent.postMessage(m, location.origin);
  addEventListener("message", (e) => {
    const m = e.data;
    if (m.type === "open") { document.getElementById("last").textContent = "open:" + m.urn + "|" + m.proxyBase; post({ type: "loaded", urn: m.urn, sheets: 0 }); }
    else document.getElementById("last").textContent = m.type + ":" + (m.theme || "");
  });
  post({ type: "ready" });
</script></body></html>`;

type Status = { connection?: string; canManageConnection?: boolean };

async function fakeViewer(page: Page, projectId: string, status: Status = {}) {
  const base = `**/api/v1/projects/${projectId}/autodesk-viewer`;
  await page.route(`${base}/status`, (r) =>
    json(r, { connect: true, configured: true, connection: "ready", canManageConnection: true, viewerVersion: "7.131.0", railwayAssets: null, schedule: false, ...status }),
  );
  await page.route("**/ee/autodesk-viewer/frame", (r) => r.fulfill({ status: 200, contentType: "text/html", body: FRAME }));
}

/** The version's state in ACC as the module would answer it for `state` (a function of the asked version id). */
async function fakeState(page: Page, projectId: string, state: (versionId: string, fileId: string) => Record<string, unknown>) {
  await page.route(`**/api/v1/projects/${projectId}/autodesk-viewer/versions/*/state`, (r) => {
    const versionId = new URL(r.request().url()).pathname.split("/").at(-2)!;
    return json(r, { name: "Istasyon.nwd", fileId: "f", versionId, connect: true, source: "none", origin: null, connection: "ready", push: null, mapping: null, derivative: null, proxyBase: null, ...state(versionId, "f") });
  });
}

type Row = { name: string; badge: string; progress?: number | null; folderPath?: string; versionId?: string; fileId?: string; exact?: boolean | null; accVersion?: number | null };
const ROWS: Row[] = [
  { name: "ARC-Istasyon.rvt", badge: "ready", folderPath: "Proje / Mimari" },
  { name: "STR-Kolonlar.rvt", badge: "translating", progress: 45, folderPath: "Proje / Statik" },
  { name: "MEP-Tesisat.rvt", badge: "pushing", folderPath: "Proje / Tesisat" },
  { name: "Koordinasyon.nwd", badge: "not_in_acc", folderPath: "Proje / Tesisat" },
  { name: "Eski-Model.rvt", badge: "failed", folderPath: "Proje / Arşiv" },
];

/** The module's model list as it would answer (`rows` with ids filled in). */
async function fakeModels(page: Page, projectId: string, rows: Row[] = ROWS) {
  const full = rows.map((r, i) => ({
    fileId: r.fileId ?? `0f8c6d8e-1111-4222-8333-00000000000${i}`,
    versionId: r.versionId ?? `0f8c6d8e-2222-4222-8333-00000000000${i}`,
    version: 2,
    folderId: "f",
    folderPath: "Proje",
    uploadedAt: "2026-12-01T09:00:00.000Z",
    revit: r.name.endsWith(".rvt"),
    progress: null,
    accVersion: 3,
    exact: true,
    error: null,
    ...r,
  }));
  await page.route(`**/api/v1/projects/${projectId}/autodesk-viewer/models`, (r) => json(r, { rows: full, truncated: false, moving: full.some((x) => x.badge === "pushing" || x.badge === "translating") }));
  return full;
}

const tab = (page: Page, name: "IFC (OpenBIM)" | "Autodesk") => page.getByRole("tablist", { name: "Görüntüleme motoru" }).getByRole("tab", { name });
const ready = (projectId: string, versionId: string) => ({
  source: "imported",
  origin: { versionNumber: 3, region: "US", exact: true, urn: URN },
  derivative: { status: "ready", progress: 100, messages: [], pointCloud: false },
  proxyBase: `/ee/autodesk-viewer/aps/${projectId}/${versionId}`,
});

test("says what is missing when the server has no Autodesk app; no Autodesk sign-in anywhere", async ({ page }) => {
  const { project } = await runState();
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  await expect(tab(page, "Autodesk")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/Henüz bir Autodesk APS uygulaması tanımlı değil/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Autodesk'e giriş yap/ })).toHaveCount(0);
});

test("the real list: the server lists Dokümanlar's Revit files, not in ACC without a connection", async ({ page }) => {
  const { project } = await runState();
  const name = `Gercek-${Date.now().toString(36)}.rvt`;
  await uploadProjectFile(page.request, project.id, project.rootFolderId, name, Buffer.from("rvt"), "application/octet-stream");
  await uploadProjectFile(page.request, project.id, project.rootFolderId, `Rapor-${Date.now().toString(36)}.pdf`, Buffer.from("%PDF"), "application/pdf");
  const list = await page.request.get(`/api/v1/projects/${project.id}/autodesk-viewer/models`);
  expect(list.ok()).toBe(true);
  const rows = (await list.json()).rows as { name: string; badge: string }[];
  expect(rows.find((r) => r.name === name)).toMatchObject({ badge: "not_in_acc" });
  expect(rows.some((r) => r.name.endsWith(".pdf"))).toBe(false);
});

test("lists the project's models on the left with their ACC state; the right side asks to choose one", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  await fakeModels(page, project.id);
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  await expect(page.getByRole("heading", { name: "Soldan bir model seçin" })).toBeVisible();
  const list = page.getByTestId("autodesk-model-list");
  const rows = list.getByTestId("autodesk-model-row");
  await expect(rows).toHaveCount(5);
  const badge = (name: string) => list.getByRole("button", { name: new RegExp(name) }).getByTestId("autodesk-model-badge");
  await expect(badge("ARC-Istasyon")).toHaveText("Hazır");
  await expect(badge("STR-Kolonlar")).toHaveText("ACC dönüştürüyor %45");
  await expect(badge("MEP-Tesisat")).toHaveText("ACC'ye gidiyor");
  await expect(badge("Koordinasyon")).toHaveText("ACC'de değil");
  await expect(badge("Eski-Model")).toHaveText("ACC hatası");
  await expect(list.getByText("Proje / Statik")).toBeVisible();
  // Search narrows by name or folder.
  await list.getByTestId("autodesk-model-search").fill("tesisat");
  await expect(rows).toHaveCount(2);
  await list.getByTestId("autodesk-model-search").fill("");
  // No ACC tree, no Autodesk sign-in.
  for (const gone of ["ACC dosyaları", "Autodesk'e giriş yapıldı (salt okunur)", "Autodesk oturumunu kapat"]) await expect(page.getByText(gone)).toHaveCount(0);
});

test("choosing a model on the left opens it on the right, by its SiteKeep file and version", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  const rows = await fakeModels(page, project.id);
  await fakeState(page, project.id, (versionId) => (versionId === rows[0]!.versionId ? ready(project.id, versionId) : { source: "pushed", origin: { versionNumber: 1, region: "US", exact: true, urn: URN }, derivative: { status: "inprogress", progress: 45, messages: [], pointCloud: false } }));
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  const list = page.getByTestId("autodesk-model-list");
  await list.getByRole("button", { name: /ARC-Istasyon/ }).click();
  await expect(page).toHaveURL(new RegExp(`motor=autodesk&file=${rows[0]!.fileId}&version=${rows[0]!.versionId}$`));
  const frame = page.frameLocator("iframe[title='Autodesk Görüntüleyici']");
  await expect(frame.locator("#last")).toHaveText(`open:${URN}|/ee/autodesk-viewer/aps/${project.id}/${rows[0]!.versionId}`);
  await expect(list.getByRole("button", { name: /ARC-Istasyon/ })).toHaveAttribute("aria-current", "true");
  // The list stays; the viewer fills the rest.
  await expect(list).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/autodesk-tab-list-model-open.png` });
  // Another row: its state on the right, no frame.
  await list.getByRole("button", { name: /STR-Kolonlar/ }).click();
  await expect(page.getByRole("heading", { name: "ACC bu dosyayı dönüştürüyor (%45)." })).toBeVisible();
  await expect(page.locator("iframe[title='Autodesk Görüntüleyici']")).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/autodesk-tab-translating.png` });
});

test("no ACC connection: a project administrator gets a button to set it up, a member is told to ask one", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id, { connection: "none" });
  await fakeModels(page, project.id, [{ name: "ARC-Istasyon.rvt", badge: "not_in_acc" }]);
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  await expect(page.getByTestId("autodesk-list-connection")).toContainText("Bu projenin ACC bağlantısı yok");
  await expect(page.getByTestId("autodesk-connection-setup")).toHaveAttribute("href", `/projects/${project.id}/forma-esitleme`);
  await expect(page.getByTestId("autodesk-connection-setup")).toHaveText("ACC bağlantısını kur");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/autodesk-tab-no-connection-admin.png` });
  await page.getByTestId("autodesk-connection-setup").click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/forma-esitleme`));

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await fakeViewer(page, project.id, { connection: "none", canManageConnection: false });
  await fakeModels(page, project.id, [{ name: "ARC-Istasyon.rvt", badge: "not_in_acc" }]);
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  await expect(page.getByTestId("autodesk-connection-ask")).toHaveText(/Bir proje yöneticisi bunu projenin Forma Eşitleme sayfasında kurar/);
  await expect(page.getByTestId("autodesk-connection-setup")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /ACC bağlantısını kur|Projenin ACC bağlantısını aç/ })).toHaveCount(0);
});

test("opens from Dokümanlar: 'Autodesk'te aç' → the Autodesk tab with that file version, the viewer filling the tab", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  await fakeState(page, project.id, (versionId) => ready(project.id, versionId));
  await fakeModels(page, project.id, []);
  const { fileId } = await uploadProjectFile(page.request, project.id, project.rootFolderId, `Istasyon-${Date.now().toString(36)}.nwd`, Buffer.from("nwd"), "application/octet-stream");

  await page.goto(`/projects/${project.id}/files/${project.rootFolderId}?file=${fileId}`);
  const open = page.getByRole("link", { name: "Autodesk'te aç" });
  await expect(open).toBeVisible();
  await open.click();

  // By SiteKeep file and version, never by a raw Autodesk address.
  await expect(page).toHaveURL(new RegExp(`/viewer\\?motor=autodesk&file=${fileId}&version=[0-9a-f-]{36}$`));
  const versionId = new URL(page.url()).searchParams.get("version")!;
  await expect(tab(page, "Autodesk")).toHaveAttribute("aria-selected", "true");
  const frame = page.frameLocator("iframe[title='Autodesk Görüntüleyici']");
  await expect(frame.locator("#last")).toHaveText(`open:${URN}|/ee/autodesk-viewer/aps/${project.id}/${versionId}`);
  // The extensions live in the viewer's toolbar now: no button row or explanation above the viewer.
  await expect(page.getByText("Eklentiler:")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "IoT sensörleri" })).toHaveCount(0);
  // The viewer fills the tab panel right of the list (no card, no margins).
  const panel = (await page.getByRole("tabpanel").boundingBox())!;
  const list = (await page.getByTestId("autodesk-model-list").boundingBox())!;
  const box = (await page.locator("iframe[title='Autodesk Görüntüleyici']").boundingBox())!;
  expect(Math.abs(box.x - (list.x + list.width))).toBeLessThanOrEqual(2);
  expect(Math.abs(box.x + box.width - (panel.x + panel.width))).toBeLessThanOrEqual(2);
  expect(Math.abs(box.height - panel.height)).toBeLessThanOrEqual(2);
});

test("a file not openable yet: ACC translating (polled), or still on its way to ACC", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  const v1 = "0f8c6d8e-1111-4222-8333-444455556661";
  const v2 = "0f8c6d8e-1111-4222-8333-444455556662";
  await fakeState(page, project.id, (versionId) =>
    versionId === v1
      ? { source: "pushed", origin: { versionNumber: 1, region: "US", exact: true, urn: URN }, derivative: { status: "inprogress", progress: 45, messages: [], pointCloud: false } }
      : { push: { status: "running", error: null, at: new Date().toISOString() } },
  );
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk&file=0f8c6d8e-1111-4222-8333-444455556660&version=${v1}`);
  await expect(page.getByRole("heading", { name: "ACC bu dosyayı dönüştürüyor (%45)." })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "45");
  await expect(page.locator("iframe[title='Autodesk Görüntüleyici']")).toHaveCount(0);
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk&file=0f8c6d8e-1111-4222-8333-444455556660&version=${v2}`);
  await expect(page.getByRole("heading", { name: "Bu dosya ACC'ye gönderiliyor." })).toBeVisible();
  await expect(page.getByText("ACC'ye gönderiliyor", { exact: true })).toBeVisible();
});

test("one menu item: Model Görüntüleyici with the IFC and Autodesk tabs; the old address redirects", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  await page.goto(`/projects/${project.id}/files`);
  const nav = page.getByLabel("Proje navigasyonu");
  await expect(nav.getByRole("link", { name: "Autodesk Görüntüleyici" })).toHaveCount(0);
  await nav.getByRole("link", { name: "Model Görüntüleyici" }).first().click();
  await expect(tab(page, "IFC (OpenBIM)")).toHaveAttribute("aria-selected", "true");

  // Autodesk tab: in the address and remembered; the menu link (no ?motor) reopens it.
  await tab(page, "Autodesk").click();
  await expect(page).toHaveURL(/motor=autodesk/);
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeVisible();
  await page.goto(`/projects/${project.id}/viewer`);
  await expect(tab(page, "Autodesk")).toHaveAttribute("aria-selected", "true");

  // Back to IFC: the Autodesk tab is kept behind it, hidden (viewer-motor-keep.spec.ts).
  await tab(page, "IFC (OpenBIM)").click();
  await expect(page).toHaveURL(/motor=ifc/);
  await expect(page.getByTestId("autodesk-viewer-tab")).toBeHidden();
  await expect(page.getByRole("complementary", { name: "Modeller" })).toBeVisible();

  // Bookmarks of the old page land on the Autodesk tab; an old raw URN is not opened (empty state).
  await page.goto(`/projects/${project.id}/autodesk-viewer?urn=dXJuOnZlcj92ZXJzaW9uPTI&name=Istasyon.rvt`);
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/viewer\\?motor=autodesk&urn=dXJuOnZlcj92ZXJzaW9uPTI&name=Istasyon.rvt`));
  await expect(tab(page, "Autodesk")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Soldan bir model seçin" })).toBeVisible();
});

test("phone: the tabs fit, the list is a sheet ('Modeller') and choosing a model closes it", async ({ page }) => {
  const { project } = await runState();
  await fakeViewer(page, project.id);
  const rows = await fakeModels(page, project.id);
  await fakeState(page, project.id, (versionId) => ready(project.id, versionId));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/projects/${project.id}/viewer?motor=autodesk`);
  const bar = page.getByRole("tablist", { name: "Görüntüleme motoru" });
  await expect(tab(page, "IFC (OpenBIM)")).toBeInViewport();
  await expect(tab(page, "Autodesk")).toBeInViewport();
  expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const box = (await bar.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  // The list is hidden behind "Modeller" (as on the IFC tab); the empty state offers it too.
  await expect(page.getByTestId("autodesk-model-list")).toBeHidden();
  await expect(page.getByRole("button", { name: "Modelleri göster" })).toBeInViewport();
  expect(await page.getByRole("tabpanel").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByTestId("autodesk-models-btn").click();
  const sheet = page.getByTestId("autodesk-model-list");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("autodesk-model-row").first()).toBeInViewport();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/autodesk-tab-phone-sheet.png` });
  await sheet.getByRole("button", { name: /ARC-Istasyon/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`version=${rows[0]!.versionId}`));
  await expect(page.frameLocator("iframe[title='Autodesk Görüntüleyici']").locator("#last")).toHaveText(new RegExp(`^open:${URN}`));
});
