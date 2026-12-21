import { PDF, P12Signer } from "@libpdf/core";

export type Stamp = { image: Uint8Array; placement: "sheet" | "corner" };

export async function signCopy(bytes: Uint8Array, cert: Uint8Array, password: string, stamp?: Stamp) {
  const pdf = await PDF.load(bytes);
  const first = pdf.getPage(0);
  const form = pdf.getForm();
  if (!first || pdf.isEncrypted || pdf.getCatalog().has("Perms") || form?.getSignatureFields().some(f => f.isSigned())) {
    throw new Error("protected");
  }
  const signer = await P12Signer.create(cert, password);
  if (stamp) {
    const separate = stamp.placement === "sheet";
    const page = separate ? pdf.addPage({size:"a4"}) : first;
    if (page.rotation !== 0 || page.width < 260 || page.height < 116) throw new Error("protected");
    const crop = page.getCropBox();
    page.drawImage(pdf.embedPng(stamp.image), {
      x: crop.x + (separate ? (crop.width - 224) / 2 : crop.width - 242),
      y: crop.y + (separate ? crop.height - 156 : 18),
      width: 224, height: 80,
    });
  }
  // Always create a separate field. An empty field may be reserved for another signer.
  const fieldName = "NNI-" + crypto.randomUUID();
  const signed = await pdf.sign({ signer, fieldName, level: "B-B", reason: "NNI-CDE" });
  return signed.bytes;
}
