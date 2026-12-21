import { expect, it } from "vitest";
import { PDF, PdfDict } from "@libpdf/core";
import { signCopy } from "../../src/features/nni/sign";

it("refuses malformed PDFs and invalid credentials without returning a stamped file", async () => {
  const cert = new Uint8Array(5);
  await expect(signCopy(cert,cert,"bad")).rejects.toThrow();
  const pdf = PDF.create();
  pdf.addPage();
  await expect(signCopy(await pdf.save(),cert,"bad")).rejects.toThrow();
});

it("refuses PDF permission signatures before trying to read the certificate", async () => {
  const pdf = PDF.create();
  pdf.addPage();
  pdf.getCatalog().set("Perms", PdfDict.of({}));
  await expect(signCopy(await pdf.save(), new Uint8Array(), "")).rejects.toThrow("protected");
});
