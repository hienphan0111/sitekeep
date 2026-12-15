/**
 * Applying a title-block suggestion fills everything it carries (docs/features/CDE_STATES.md "Codes"):
 * a wrongly named drawing whose title block says REV P01.03 is uploaded into a work-in-progress folder
 * with a naming standard; after "Apply" the revision field shows P01.03 (it kept the prefilled
 * P01.01) and the version is stored with it.
 */
import { PDFDocument, StandardFonts } from "pdf-lib";
import { test, expect, runState } from "../support/fixtures";

const STANDARD = {
  delimiter: "-",
  fields: [
    { name: "Proje", type: "list", values: [{ code: "ZAVM", description: "Zirve Ankara Veri Merkezi" }] },
    { name: "Firma", type: "list", values: [{ code: "CNS", description: "CNS" }] },
    { name: "Hacim", type: "list", values: [{ code: "ZZ" }] },
    { name: "Rol", type: "list", values: [{ code: "S" }, { code: "A" }] },
    { name: "Kat", type: "list", values: [{ code: "B1" }] },
    { name: "Alt Disiplin", type: "number", digits: 4 },
    { name: "Tip", type: "list", values: [{ code: "DR" }] },
    { name: "Aşama", type: "list", values: [{ code: "SD" }] },
    { name: "Numara", type: "number", digits: 4 },
  ],
};

async function drawing(code: string, rev: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([1190, 842]);
  const put = (text: string, x: number, y: number, size = 8) => page.drawText(text, { x, y, size, font });
  put("ZEMIN KAT PLANI", 80, 780, 18);
  put("PROJE", 860, 230, 6);
  put("ZIRVE ANKARA VERI MERKEZI", 860, 218, 9);
  put("PAFTA ADI", 860, 196, 6);
  put("ZEMIN KAT PLANI", 860, 184, 10);
  put(`Çizim No: ${code}`, 860, 140, 7);
  put("REV", 1000, 100, 6);
  put(rev, 1000, 88, 10);
  return Buffer.from(await doc.save());
}

test("upload: Apply on a title-block suggestion also fills the revision (P01.03, not the prefilled P01.01)", async ({ page }) => {
  test.setTimeout(120_000);
  const { project } = await runState();
  const api = `/api/v1/projects/${project.id}`;
  const run = Date.now().toString(36);
  const root = (await (await page.request.get(`${api}/folders/${project.rootFolderId}/contents`)).json()) as { folders: { id: string; state: string | null }[] };
  const wipId = root.folders.find((f) => f.state === "wip")!.id;
  const std = await page.request.post(`${api}/naming-standards`, { data: { name: `Kodlama rev ${run}`, ...STANDARD } });
  expect(std.ok(), await std.text()).toBe(true);
  const target = ((await (await page.request.post(`${api}/folders`, { data: { parentId: wipId, name: `Antet rev ${run}` } })).json()) as { id: string }).id;
  expect((await page.request.patch(`${api}/folders/${target}`, { data: { namingStandardId: ((await std.json()) as { id: string }).id } })).ok()).toBe(true);

  const code = `ZAVM-CNS-ZZ-A-B1-0204-DR-SD-${String(Date.now() % 10000).padStart(4, "0")}`;
  await page.goto(`/projects/${project.id}/files/${target}`);
  await page.locator(".docs-toolbar input[type=file]").setInputFiles({ name: `yanlis-ad-${run}.pdf`, mimeType: "application/pdf", buffer: await drawing(code, "P01.03") });
  const dialog = page.getByRole("dialog", { name: /Yükle/ });
  const codes = dialog.getByTestId("upload-codes");
  await expect(codes.getByLabel("Revizyon")).toHaveValue("P01.01");
  await expect(dialog).toContainText(`${code}.pdf`, { timeout: 30_000 });
  await dialog.getByRole("button", { name: "Uygula", exact: true }).click();
  await expect(codes.getByLabel("Revizyon")).toHaveValue("P01.03");
  await dialog.getByRole("button", { name: "1 Dosyayı Yükle" }).click();
  await expect(dialog.getByText(/Yüklendi · V1/)).toBeVisible();
  await dialog.locator(".dialog-actions").getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByRole("row").filter({ hasText: code }).getByTestId("code-revision")).toHaveText("P01.03");
});
