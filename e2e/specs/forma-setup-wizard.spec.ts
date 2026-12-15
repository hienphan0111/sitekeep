/**
 * New-project wizard → "ACC / Forma'ya Bağla" (Connect 0.7.0, SDK 0.23.0 module step; issue #204 item 5).
 * The e2e server has no Autodesk app, so the browser answers the module's Autodesk endpoints: the step is
 * offered, the Autodesk sign-in leaves the page and comes back to /home?newProject=1, the wizard opens again
 * on the same step with its draft, the hub / project / folder mappings are chosen and the create request
 * carries them. Connect 0.13.1: "Dokümanları ACC ile eşitle" is offered as on Forma Eşitleme's connect form (on by
 * default, write scopes asked, Project Files with Shared + Published); the per-folder mappings only when it is off.
 * The server side of the step (grant, connection, mappings, mirror, audit) is covered by
 * apps/server/test/modules/connect/autodesk-two-way.test.ts and autodesk-mirror.test.ts.
 */
import type { Page, Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { test, expect } from "../support/fixtures";
import { needsModules } from "../support/modules";

needsModules("connect");

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const GRANT = "3f0c7a52-1b7e-4c3e-9b55-6a1d2e8f0a11";

async function fakeAutodeskSetup(page: Page) {
  const state = { signedIn: false, authorize: [] as unknown[] };
  await page.route("**/api/v1/integrations/autodesk/setup", (route) =>
    json(route, { configured: true, clientId: "e2e-app", defaultRegion: "US", grant: state.signedIn ? { id: GRANT, scopes: ["data:read", "data:write", "data:create"], write: true, expiresAt: "2099-01-01T00:00:00Z" } : null }),
  );
  await page.route("**/api/v1/integrations/autodesk/setup/authorize", (route) => {
    state.authorize.push(route.request().postDataJSON());
    state.signedIn = true;
    // Autodesk's page is skipped: the callback's redirect back to the wizard.
    return json(route, { authorizeUrl: "/home?newProject=1&autodesk=setup" });
  });
  await page.route("**/api/v1/integrations/autodesk/setup/catalog*", (route) =>
    json(route, {
      available: true,
      clientId: "e2e-app",
      hubs: [{ id: "b.hub", name: "7Dimensions", region: "EMEA", acc: true, projects: [{ id: "b.acc-1", name: "Metro Hattı" }], via: ["user"], needsIntegration: false }],
      app: { available: false, error: null, publicClient: true },
      user: { signedIn: true, error: null, warnings: [] },
    }),
  );
  await page.route("**/api/v1/integrations/autodesk/setup/folders*", (route) => {
    const folder = new URL(route.request().url()).searchParams.get("folder");
    if (!folder) return json(route, { folders: [{ id: "urn:pf", name: "Project Files", updatedAt: null }] });
    if (folder === "urn:pf")
      return json(route, {
        folders: [
          { id: "urn:shared", name: "Shared", updatedAt: null },
          { id: "urn:published", name: "Published", updatedAt: null },
          { id: "urn:wip", name: "WIP", updatedAt: null },
        ],
      });
    return json(route, { folders: [] });
  });
  return state;
}

async function next(page: Page) {
  await page.getByRole("dialog", { name: "Yeni Proje" }).getByRole("button", { name: "İleri", exact: true }).click();
}

/** The dry run and create go to the real server without the module step (its grant exists only in this browser). */
async function keepCreateRequests(page: Page) {
  const sent: Record<string, unknown>[] = [];
  const withoutStep = async (route: Route, report: boolean) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    const { extensions: _e, ...rest } = body;
    const response = await route.fetch({ postData: JSON.stringify(rest) });
    const answer = await response.json();
    return json(route, report ? { ...answer, extensions: [{ id: "connect.autodesk", module: "connect", status: "applied", notes: ["Metro Hattı ACC projesine bağlandı."] }] } : answer, response.status());
  };
  await page.route("**/api/v1/projects/setup/preview", (route) => withoutStep(route, false));
  await page.route("**/api/v1/projects/from-template", (route) => withoutStep(route, true));
  return sent;
}

/** New project from the ISO 19650 template up to the module's step. */
async function openAccStep(page: Page) {
  const s = randomUUID().slice(0, 6).toUpperCase();
  await page.goto("/home");
  await page.getByRole("button", { name: "Yeni proje" }).click();
  const dialog = page.getByRole("dialog", { name: "Yeni Proje" });
  await dialog.getByTestId("new-project-wizard").click();
  await dialog.getByRole("radio", { name: /English/ }).check();
  await next(page);
  await dialog.locator('[data-template="iso19650-yapim-en"]').click();
  await next(page);
  await dialog.getByLabel("Proje adı").fill(`ACC Wizard ${s}`);
  await dialog.getByLabel("Proje kodu").fill(`ACC${s}`);
  for (let i = 0; i < 8; i++) await next(page);
  await expect(dialog.getByRole("heading", { name: /Adım 11 \/ 12: ACC \/ Forma'ya Bağla/ })).toBeVisible();
  return dialog;
}

test("set-up wizard: Connect to ACC / Forma mirrors Documents with ACC by default, as the connect form does", async ({ page }) => {
  test.setTimeout(120_000);
  const autodesk = await fakeAutodeskSetup(page);
  const sent = await keepCreateRequests(page);
  let dialog = await openAccStep(page);
  const step = dialog.getByTestId("acc-setup-step");
  await step.getByTestId("acc-setup-connect").check();
  // Ticked by default, with the connect form's text; records stay ACC → SiteKeep.
  await expect(step.getByTestId("acc-setup-mirror")).toBeChecked();
  await expect(step.getByText("Dokümanları ACC ile eşitle: tüm klasörler, iki yönlü")).toBeVisible();
  await step.getByTestId("acc-setup-signin").click();
  // The mirror sends to ACC: write scopes are asked although the records only come in.
  expect(autodesk.authorize).toEqual([{ write: true }]);

  await expect(page).toHaveURL(/\/home\?newProject=1/);
  dialog = page.getByRole("dialog", { name: "Yeni Proje" });
  const again = dialog.getByTestId("acc-setup-step");
  await expect(again.getByText("Autodesk'e giriş yapıldı (okuma ve yazma)")).toBeVisible();
  await expect(again.getByTestId("acc-setup-mirror")).toBeChecked();
  await again.getByTestId("acc-setup-project").selectOption({ label: "Metro Hattı" });
  // Project Files, Shared + Published (the template uses the ISO states); no per-folder mappings while it is on.
  const choices = again.getByTestId("acc-setup-mirror-choices");
  await expect(choices.getByTestId("forma-mirror-how")).toContainText("Hiçbir tarafta dosya silinmez");
  await expect(choices.getByTestId("forma-mirror-acc")).toHaveValue("urn:pf");
  await expect(choices.getByTestId("forma-mirror-state-shared")).toBeChecked();
  await expect(choices.getByTestId("forma-mirror-state-published")).toBeChecked();
  await expect(choices.getByTestId("forma-mirror-state-wip")).not.toBeChecked();
  await expect(choices.getByTestId("forma-mirror-state-none")).not.toBeChecked();
  await expect(choices.getByText(/Varsayılan: Paylaşılan ve Yayınlanan/)).toBeVisible();
  await expect(again.getByTestId("acc-setup-mappings")).toHaveCount(0);
  await expect(again.getByTestId("acc-setup-outbound")).toContainText("Paylaşılan, Yayınlanan");
  await expect(again.getByTestId("acc-setup-outbound")).toContainText("Project Files");
  // No state chosen: "Next" says what is missing.
  await choices.getByTestId("forma-mirror-state-shared").uncheck();
  await choices.getByTestId("forma-mirror-state-published").uncheck();
  await expect(dialog.getByTestId("setup-problems")).toContainText("en az bir klasör durumu");
  await choices.getByTestId("forma-mirror-state-shared").check();
  await choices.getByTestId("forma-mirror-state-published").check();
  await next(page);

  await expect(dialog.getByText("Dokümanlar (proje kökü) ↔ ACC Project Files · çift yönlü")).toBeVisible();
  await expect(dialog.getByText("Her şey uygun. Proje oluşturulabilir.")).toBeVisible();
  await dialog.getByRole("button", { name: "Projeyi Oluştur" }).click();
  await expect(dialog.getByTestId("setup-report").getByTestId("setup-module-steps").locator('[data-step="connect.autodesk"]')).toHaveAttribute("data-status", "applied");
  expect(sent.at(-1)!.extensions).toMatchObject({
    "connect.autodesk": {
      grantId: GRANT,
      projectId: "b.acc-1",
      mirror: { on: true, externalFolderId: "urn:pf", externalFolderPath: "Project Files", pushStates: ["shared", "published"] },
    },
  });
});

test("set-up wizard: with the mirror turned off, Connect to ACC / Forma signs in, comes back with the draft and sends the mappings", async ({ page }) => {
  test.setTimeout(120_000);
  const autodesk = await fakeAutodeskSetup(page);
  // What the wizard sends is kept, and the create answer gets the step's report.
  const sent = await keepCreateRequests(page);
  // The module's step, before the summary: 12 steps with Connect offered.
  let dialog = await openAccStep(page);
  const step = dialog.getByTestId("acc-setup-step");
  await step.getByTestId("acc-setup-connect").check();
  // The documents mirror turned off: the per-folder mappings of before.
  await step.getByTestId("acc-setup-mirror").uncheck();
  await step.getByTestId("acc-setup-direction").selectOption("both");
  // Sign-in first: "Next" says what is missing.
  await expect(dialog.getByTestId("setup-problems")).toContainText("Autodesk ile giriş yapın");
  await step.getByTestId("acc-setup-signin").click();
  // Write scopes are asked because SiteKeep → ACC is chosen.
  expect(autodesk.authorize).toEqual([{ write: true }]);

  // Back from Autodesk: the projects page opens the wizard again on the same step with its choices.
  await expect(page).toHaveURL(/\/home\?newProject=1/);
  dialog = page.getByRole("dialog", { name: "Yeni Proje" });
  await expect(dialog.getByRole("heading", { name: /Adım 11 \/ 12/ })).toBeVisible();
  const again = dialog.getByTestId("acc-setup-step");
  await expect(again.getByText("Autodesk'e giriş yapıldı (okuma ve yazma)")).toBeVisible();
  await expect(again.getByTestId("acc-setup-direction")).toHaveValue("both");
  await expect(again.getByTestId("acc-setup-mirror")).not.toBeChecked();
  await again.getByTestId("acc-setup-project").selectOption({ label: "Metro Hattı" });
  // Shared → 20-SHARED and Published → 30-PUBLISHED are proposed; WIP is not.
  const mappings = again.getByTestId("acc-setup-mappings");
  await expect(mappings.locator("tbody tr")).toHaveCount(2);
  await expect(again.getByTestId("acc-setup-outbound")).toContainText("20-SHARED");
  await next(page);

  // Summary: the step's lines, then create.
  await expect(dialog.getByText("Metro Hattı", { exact: false }).first()).toBeVisible();
  await expect(dialog.getByText("Her şey uygun. Proje oluşturulabilir.")).toBeVisible();
  await dialog.getByRole("button", { name: "Projeyi Oluştur" }).click();
  const report = dialog.getByTestId("setup-report");
  await expect(report.getByTestId("setup-module-steps").locator('[data-step="connect.autodesk"]')).toHaveAttribute("data-status", "applied");

  const created = sent.at(-1)!;
  expect(created.extensions).toMatchObject({
    "connect.autodesk": {
      grantId: GRANT,
      hubId: "b.hub",
      projectId: "b.acc-1",
      region: "EMEA",
      recordDirection: "both",
      mirror: { on: false },
      mappings: [
        { externalFolderId: "urn:shared", externalFolderPath: "Project Files/Shared", folderPath: "20-SHARED", direction: "both" },
        { externalFolderId: "urn:published", externalFolderPath: "Project Files/Published", direction: "both" },
      ],
    },
  });
});
