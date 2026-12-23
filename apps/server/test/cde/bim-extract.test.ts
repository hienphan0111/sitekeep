import path from "node:path";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractBimSections } from "../../src/cde/bim-extract.js";
import { withRequestLanguage } from "../../src/i18n/index.js";

const p = (text: string) => "<w:p><w:r><w:t>" + text + "</w:t></w:r></w:p>";
const heading = (text: string) => p(text).replace("<w:p>", '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>');

async function docx(body: string) {
  const zip = new JSZip();
  zip.file("word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body + "</w:body></w:document>");
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function pdf(pages: string[]) {
  const doc = await PDFDocument.create();
  for (const text of pages) {
    const page = doc.addPage([450, 220]);
    if (text) page.drawText(text, { x: 28, y: 180, size: 14 });
  }
  return Buffer.from(await doc.save());
}

describe("BIM draft extraction", () => {
  it("keeps Word headings, runs, tables and line breaks in reading order, excluding deletions", async () => {
    const input = await docx(
      heading("1. Mục đích") + p("Trình &amp; phê duyệt") + heading("2.1 Chất lượng") +
      '<w:tbl><w:tr><w:tc>' + p("Mô hình") + '</w:tc><w:tc>' + p("IFC") + '</w:tc></w:tr></w:tbl>' +
      '<w:p><w:r><w:t>Điểm tối </w:t><w:t>thiểu 95%</w:t><w:br/><w:t>Lần 1</w:t></w:r></w:p>' +
      '<w:del>' + p("Đã hủy") + '</w:del><w:p><w:r><w:drawing/></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>Ẩn</w:t></w:r></w:p>',
    );
    const { sections, warnings } = await extractBimSections(input, "BEP.DOCX");
    expect(sections.map(s => s.title)).toEqual(["1. Mục đích", "2.1 Chất lượng"]);
    expect(sections[0]!.body).toContain("Trình & phê duyệt");
    expect(sections[1]!.body).toContain("Mô hình\tIFC\nĐiểm tối thiểu 95%\nLần 1");
    expect(sections[1]!.body).not.toContain("Đã hủy");
    expect(sections[1]!.body).not.toContain("Ẩn");
    expect(warnings).toContain("embeddedImages");
  });

  it("keeps numbered requirements in body text so each proposal can cite its source", async () => {
    const rule = "2. Điểm chất lượng IFC phải đạt ít nhất 95%.";
    const input = await docx(p(rule) + p("Áp dụng cho tất cả các bộ môn."));
    const { sections } = await extractBimSections(input, "BEP.docx");
    expect(sections[0]!.body).toContain(rule);
  });

  it("uses meaningful labels for plain numbered Word headings while retaining numbered requirements", async () => {
    const content = p("1. Kiểm tra mô hình") + p("Điểm chất lượng IFC tối thiểu 90%.")
      + p("2.1 Quy định tải lên") + p("Khi tải lên, mỗi tệp tối đa 10 MiB.");
    const { sections } = await extractBimSections(await docx(content), "BEP.docx");
    expect(sections.map(s=>s.title)).toEqual(["Kiểm tra mô hình","Quy định tải lên"]);
    expect(sections[0]!.body).toContain("1. Kiểm tra mô hình");
  });

  it("does not truncate long clauses or split Unicode characters in half", async () => {
    const content = "x".repeat(19999) + "🧭" + " Kết thúc";
    const { sections } = await extractBimSections(await docx(p(content)), "A.docx");
    expect(sections.map(s => s.body).join("")).toBe(content);
    expect(sections).toHaveLength(2);
    for (const s of sections) {
      expect(s.body.length).toBeLessThanOrEqual(20000);
      expect(s.title.length).toBeLessThanOrEqual(160);
      expect(s.body).not.toMatch(/[\ud800-\udbff]$/);
    }
  });

  it("preserves source numbers when a PDF page is empty and reports partial extraction", async () => {
    const input = await pdf(["First clause", "", "IFC score >= 90%"]);
    const { sections, warnings } = await withRequestLanguage(() => "vi", () => extractBimSections(input, "bep.pdf"));
    expect(sections.map(s => s.title)).toEqual(["Trang 1", "Trang 3"]);
    expect(sections.map(s => s.body)).toEqual(["First clause", "IFC score >= 90%"]);
    expect(warnings).toContain("missingPages");
  });

  it("joins successive PDF glyph runs into intact terms", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([420, 200]);
    page.drawText("IF", { x: 24, y: 160, size: 12, font });
    page.drawText("C score >= 90%", { x: 24 + font.widthOfTextAtSize("IF", 12), y: 160, size: 12, font });
    const { sections } = await extractBimSections(Buffer.from(await doc.save()), "BEP.pdf");
    expect(sections[0]!.body).toBe("IFC score >= 90%");
  });

  it("groups over 40 pages without dropping traceable page labels or text", async () => {
    const input = await pdf(Array.from({ length: 45 }, (_, i) => "Clause-" + (i + 1)));
    const { sections, warnings } = await withRequestLanguage(() => "vi", () => extractBimSections(input, "bep.pdf"));
    expect(warnings).toContain("groupedSections");
    expect(sections.length).toBeLessThanOrEqual(40);
    expect(new Set(sections.map(s => s.id)).size).toBe(sections.length);
    const content = sections.map(s => s.body).join("\n");
    expect(content).toMatch(/Trang 1\b[\s\S]+Clause-1\b[\s\S]+Trang 45\b[\s\S]+Clause-45/);
  });

  it("rejects unsupported, mislabeled and malformed files with public errors", async () => {
    const word = await docx(p("Title"));
    for (const [bytes, name] of [
      [word, "A.doc"], [word, "A.pdf"], [Buffer.from("corrupt"), "A.docx"],
      [await docx("<!DOCTYPE word>"), "A.docx"], [await docx("<w:p><w:t>x</w:t>"), "A.docx"],
      [await docx(p("x&#0;")), "A.docx"],
    ] as const) {
      await expect(extractBimSections(bytes, name)).rejects.toMatchObject({ status: 400, msg: { key: "cde:bim.importInvalid" } });
    }
  });

  it("rejects an empty document or scan when OCR is off instead of returning an empty draft", async () => {
    for (const [bytes, name] of [[await docx(p(" ")), "BEP.docx"], [await pdf([""]), "BEP.pdf"]] as const) {
      await expect(extractBimSections(bytes, name)).rejects.toMatchObject({ status: 400, msg: { key: "cde:bim.importEmpty" } });
    }
  });

  it("enforces input, inflated XML, character and page limits before suggesting anything", async () => {
    for (const [bytes, name] of [
      [Buffer.alloc(15 * 1024 * 1024 + 1), "A.pdf"], [await docx(p(" ".repeat(8 * 1024 * 1024))), "A.docx"],
      [await docx(p("X".repeat(240001))), "A.docx"], [await pdf(Array(121).fill("X")), "A.pdf"],
    ] as const) {
      await expect(extractBimSections(bytes, name)).rejects.toMatchObject({ status: 413, msg: { key: "cde:bim.importLimit" } });
    }
  });

  it("reads an image-only page offline only with OCR permission and warns that it was transcribed", async () => {
    GlobalFonts.registerFromPath(path.resolve(__dirname, "../../assets/fonts/LiberationSans-Regular.ttf"), "BEPScan");
    const canvas = createCanvas(900, 360);
    const g = canvas.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = "black";
    g.font = "52px BEPScan";
    g.fillText("IFC score minimum 95%", 45, 159);
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(canvas.toBuffer("image/png"));
    doc.addPage([300, 120]).drawImage(image, { width: 300, height: 120 });
    const input = Buffer.from(await doc.save());
    const result = await extractBimSections(input, "BEP.pdf", { ocr: true });
    expect(result.sections[0]!.body).toContain("95");
    expect(result.warnings).toEqual(["ocrUsed"]);
  });
});
