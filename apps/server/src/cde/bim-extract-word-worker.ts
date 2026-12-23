/** Parse untrusted Word XML outside the request thread. No relationships are opened.
 * Native Node workers also run this .ts file in development, so use no relative runtime imports. */
import { parentPort, workerData } from "node:worker_threads";
import { DOMParser } from "@xmldom/xmldom";
import yauzl from "yauzl";

const XML_LIMIT = 8 * 1024 * 1024;
const limit = new Error("limit");
const invalid = new Error("invalid");

export interface WordSource {
  paragraphs: { text: string; heading: boolean }[];
  hasImages: boolean;
}

/** Inflate only the document body, counting actual bytes as well as declared size. */
async function documentXml(bytes: Buffer): Promise<string> {
  const zip = await yauzl.fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true });
  try {
    if (zip.entryCount > 5000) throw limit;
    let data: Buffer | undefined;
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName === "word/vbaProject.bin") throw invalid;
      if (entry.fileName !== "word/document.xml") continue;
      if (entry.uncompressedSize > XML_LIMIT) throw limit;
      if (data || entry.isEncrypted()) throw invalid;
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of await zip.openReadStreamPromise(entry)) {
        size += chunk.length;
        if (size > XML_LIMIT) throw limit;
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks);
    }
    if (!data) throw invalid;
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } finally {
    zip.close();
  }
}

function readWord(xml: string, maxText: number): WordSource {
  if (/<!DOCTYPE|<!ENTITY|\0/i.test(xml)) throw invalid;
  const parser = new DOMParser({ errorHandler: () => { throw invalid; } });
  const root = parser.parseFromString(xml, "application/xml").documentElement;
  if (root?.localName !== "document") throw invalid;
  const body = root.getElementsByTagNameNS("*", "body");
  if (body.length !== 1) throw invalid;
  const result: WordSource = { paragraphs: [], hasImages: false };
  let text = "", heading = false, total = 0;
  const flush = () => {
    const value = text.trim();
    if (value) {
      if (/[\0\ud800-\udfff]/u.test(value)) throw invalid;
      total += value.length;
      if (total > maxText) throw limit;
      result.paragraphs.push({ text: value, heading });
    }
    text = "";
    heading = false;
  };

  // Word runs can split a word at a formatting change. Insert separators only at
  // explicit breaks, between cells and between paragraphs. Deleted text is obsolete.
  function visit(el: Element, depth: number, inRow: boolean) {
    if (depth > 96) throw limit;
    const tag = el.localName;
    switch (tag) {
      case "del": case "moveFrom": case "instrText": case "pPrChange": return;
      case "drawing": case "pict": case "object": case "altChunk": result.hasImages = true; return;
      case "r": {
        const hidden = el.getElementsByTagNameNS(root.namespaceURI, "vanish").item(0);
        if (hidden && !/^(?:0|false|off)$/i.test(hidden.getAttributeNS(root.namespaceURI, "val") ?? "")) return;
        break;
      }
      case "pStyle": {
        const style = el.getAttributeNS(root.namespaceURI, "val") ?? "";
        if (!inRow && /^(?:heading|title|tiêu đề|başlık)\s*\d*$/iu.test(style)) heading = true;
        return;
      }
      case "t": text += el.textContent ?? ""; return;
      case "tab": text += "\t"; return;
      case "cr": case "br": text += "\n"; return;
      case "noBreakHyphen": text += "-"; return;
      case "tr": flush(); break;
    }
    for (let node = el.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 1) visit(node as Element, depth + 1, inRow || tag === "tr");
    }
    if (tag === "tc") text = text.trimEnd() + "\t";
    if (tag === "p" && inRow) text += " ";
    if ((tag === "p" && !inRow) || tag === "tr") flush();
  }

  visit(body.item(0)!, 0, false);
  return result;
}

documentXml(Buffer.from(workerData.bytes as Uint8Array))
  .then(xml => readWord(xml, workerData.maxText))
  .then(data => parentPort!.postMessage({ data }))
  .catch(error => parentPort!.postMessage({ error: error === limit ? "limit" : "invalid" }));
