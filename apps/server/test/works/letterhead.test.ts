/**
 * Project letterhead of official letters (docs/features/CORRESPONDENCE.md "Letterhead"): the PDF
 * prints the logos, the title and the footer lines on every page; the API stores and checks it.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { emptyLetter, normalizeLetterhead } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, users } from "../../src/db/schema.js";
import { extractPdfText } from "../../src/docintel/extract.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { letterPdf } from "../../src/works/letter-pdf.js";
import { projectLetterhead } from "../../src/works/pdf-attachments.js";

const PW = "Sifre-1234567";

function image(type: "png" | "jpeg", w = 400, h = 140): string {
  const c = createCanvas(w, h);
  const g = c.getContext("2d");
  g.fillStyle = type === "png" ? "#002e6d" : "#f58a33";
  g.fillRect(0, 0, w, h);
  const bytes = type === "png" ? c.toBuffer("image/png") : c.toBuffer("image/jpeg");
  return `data:image/${type};base64,${bytes.toString("base64")}`;
}

/** Image XObjects drawn on each page. */
function imagesPerPage(doc: PDFDocument): number[] {
  return doc.getPages().map((pg) => {
    const xo = pg.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    return xo ? xo.keys().length : 0;
  });
}

async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const out = await extractPdfText({ data: new Uint8Array(bytes) }, { maxPages: 20 });
  return out.pages.map((p) => p.items.map((i) => i.s).join("\n"));
}

const LH = {
  enabled: true,
  logoLeft: image("png"),
  logoRight: image("jpeg"),
  title: "TRABZON RAYLI SİSTEM İNŞAATI ADİ ORTAKLIĞI TİCARİ İŞLETMESİ",
  footerLines: ["MİMAR SİNAN MAHALLESİ ÇAVUŞDERE CADDESİ KAPI NO : 41/A İÇ KAPI NO : 30 ÜSKÜDAR / İSTANBUL", "ÜSKÜDAR VERGİ DAİRESİ : 859 154 8753"],
};

describe("letter PDF with a letterhead", () => {
  it("prints logos, title and footer lines on every page; without it the PDF is as before", async () => {
    const letter = emptyLetter();
    letter.recipient = { name: "Altyapı Yatırımları Genel Müdürlüğü", address: "Ankara", email: "" };
    letter.body = Array.from({ length: 90 }, (_, i) => `Paragraf ${i + 1}: Trabzon Tramvay Hattı 1. Etap işi ile ilgili uzun bir metin satırı.`).join("\n\n");
    letter.signer = { name: "Ali Veli", title: "Proje Müdürü" };
    const base = {
      company: "Trabzon Raylı Sistem İnşaatı Adi Ortaklığı",
      projectCode: "T1",
      projectName: "Trabzon Tramvay Hattı 1. Etap",
      number: "ANK-001",
      date: "2026-11-30",
      title: "Sağlık Tetkikleri Hk.",
      letter,
      projectRef: null,
      docNo: null,
      references: [],
    };
    const withLh = await letterPdf({ ...base, letterhead: projectLetterhead({ letterhead: LH }) });
    const doc = await PDFDocument.load(withLh);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(imagesPerPage(doc).every((n) => n === 2)).toBe(true);
    const pages = await pdfText(withLh);
    for (const t of pages) {
      expect(t).toContain("TRABZON RAYLI SİSTEM İNŞAATI ADİ ORTAKLIĞI TİCARİ İŞLETMESİ");
      expect(t).toContain("ÜSKÜDAR VERGİ DAİRESİ : 859 154 8753");
    }
    // The letterhead takes the place of the sender / project header.
    expect(pages[0]).not.toContain("T1 · Trabzon Tramvay Hattı 1. Etap");
    expect(pages.join("\n")).toContain("Paragraf 90:");

    const plain = await letterPdf(base);
    const plainDoc = await PDFDocument.load(plain);
    expect(imagesPerPage(plainDoc).every((n) => n === 0)).toBe(true);
    expect((await pdfText(plain))[0]).toContain("T1 · Trabzon Tramvay Hattı 1. Etap");
    // The footer lines take room: the letterhead version needs at least as many pages.
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(plainDoc.getPageCount());
  });

  it("is off unless enabled; bad logos are dropped", () => {
    expect(projectLetterhead({ letterhead: { ...LH, enabled: false } })).toBeNull();
    expect(projectLetterhead(null)).toBeNull();
    const lh = projectLetterhead({ letterhead: { ...LH, logoLeft: "data:image/gif;base64,R0lGOD" } })!;
    expect(lh.logoLeft).toBeNull();
    expect(lh.logoRight?.type).toBe("jpeg");
    expect(normalizeLetterhead({ footerLines: [" a ", "", "b", "c", "d", "e"] }).footerLines).toEqual(["a", "b", "c", "d"]);
  });
});

describe("letterhead API", () => {
  let app: FastifyInstance;
  let handle: DbHandle;
  let dir: string;
  let pid: string;
  let admin: string;
  let member: string;

  const call = (method: "GET" | "PUT", url: string, cookie: string, payload?: unknown) =>
    app.inject({ method, url: `/api/v1${url}`, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  const login = async (email: string) => {
    const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
    return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "7dcde-letterhead-"));
    handle = await openDb("memory://");
    const storage = new LocalStorage(path.join(dir, "storage"));
    app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
    const passwordHash = await hashPassword(PW);
    await handle.db.insert(users).values([
      { email: "admin@7d.test", name: "Admin", passwordHash, isAdmin: true },
      { email: "member@7d.test", name: "Member", passwordHash },
    ]);
    admin = await login("admin@7d.test");
    member = await login("member@7d.test");
    const p = await app.inject({ method: "POST", url: "/api/v1/projects", headers: { cookie: admin }, payload: { code: "T1", name: "Trabzon" } });
    pid = p.json().id;
    await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/members`, headers: { cookie: admin }, payload: { email: "member@7d.test" } });
  });

  afterAll(async () => {
    await app.close();
    await handle.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("is off by default; project administrators set it, members read it", async () => {
    expect((await call("GET", `/projects/${pid}/letterhead`, member)).json()).toEqual({ enabled: false, logoLeft: null, logoRight: null, title: "", footerLines: [] });
    expect((await call("PUT", `/projects/${pid}/letterhead`, member, { enabled: true })).statusCode).toBe(403);
    const put = await call("PUT", `/projects/${pid}/letterhead`, admin, LH);
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({ enabled: true, title: LH.title, footerLines: LH.footerLines });
    expect((await call("GET", `/projects/${pid}/letterhead`, member)).json().logoLeft).toBe(LH.logoLeft);
    // The project DTO does not carry the logos.
    expect((await call("GET", `/projects/${pid}`, member)).body).not.toContain("base64");

    const [row] = await handle.db.select().from(auditLog).where(eq(auditLog.action, "project.letterhead_updated")).orderBy(desc(auditLog.id)).limit(1);
    expect(row!.details).toMatchObject({ enabled: true, logoLeft: true, logoRight: true, logoLeftChanged: true });
    expect(JSON.stringify(row!.details)).not.toContain("base64");

    // Partial update keeps the logos.
    const off = await call("PUT", `/projects/${pid}/letterhead`, admin, { title: "Yeni Başlık" });
    expect(off.json()).toMatchObject({ enabled: true, title: "Yeni Başlık" });
    expect(off.json().logoRight).toBe(LH.logoRight);
  });

  it("refuses logos that are not PNG or JPEG, or too large", async () => {
    const gif = await call("PUT", `/projects/${pid}/letterhead`, admin, { logoLeft: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" });
    expect(gif.statusCode).toBe(400);
    // Claims to be PNG but is not.
    const fake = await call("PUT", `/projects/${pid}/letterhead`, admin, { logoLeft: `data:image/png;base64,${Buffer.from("not a png at all").toString("base64")}` });
    expect(fake.statusCode).toBe(400);
    const huge = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(700 * 1024, 7)]);
    const big = await call("PUT", `/projects/${pid}/letterhead`, admin, { logoLeft: `data:image/png;base64,${huge.toString("base64")}` });
    expect(big.statusCode).toBe(400);
    expect(big.json().message).toContain("KB");
    // Removing a logo.
    const removed = await call("PUT", `/projects/${pid}/letterhead`, admin, { logoLeft: null });
    expect(removed.json().logoLeft).toBeNull();
  });

  it("previews a sample letter on the letterhead", async () => {
    expect((await call("GET", `/projects/${pid}/letterhead/preview.pdf`, member)).statusCode).toBe(403);
    const res = await call("GET", `/projects/${pid}/letterhead/preview.pdf`, admin);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    const text = (await pdfText(res.rawPayload)).join("\n");
    expect(text).toContain("Yeni Başlık");
    expect(text).toContain("ÜSKÜDAR VERGİ DAİRESİ : 859 154 8753");
  });
});
