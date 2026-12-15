import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { encodeModel, modelEncoding } from "../../src/files/model-delivery.js";

describe("viewer model encoding", () => {
  it("prefers brotli, then gzip, and honours q=0", () => {
    expect(modelEncoding("gzip, deflate, br, zstd")).toBe("br");
    expect(modelEncoding("gzip, deflate")).toBe("gzip");
    expect(modelEncoding("br;q=0, gzip;q=0.5")).toBe("gzip");
    expect(modelEncoding("identity")).toBe("identity");
    expect(modelEncoding(undefined)).toBe("identity");
    expect(modelEncoding(["deflate", "BR"])).toBe("br");
  });

  it("compresses the stream and passes it through unchanged without an encoding", async () => {
    const body = Buffer.from("fragments ".repeat(1000));
    const br = encodeModel(Readable.from([body]), "br", body.length);
    const chunks: Buffer[] = [];
    for await (const c of br) chunks.push(c as Buffer);
    expect(brotliDecompressSync(Buffer.concat(chunks)).equals(body)).toBe(true);
    expect(await text(encodeModel(Readable.from([body]), "identity", body.length))).toBe(body.toString());
  });

  it("fails the compressed stream when the stored stream fails", async () => {
    const broken = new Readable({
      read() {
        this.destroy(new Error("storage gone"));
      },
    });
    const out = encodeModel(broken, "gzip", 10);
    await expect(text(out)).rejects.toThrow();
  });
});

describe("viewer files stored as brotli", () => {
  it("are sent as stored with br, decoded otherwise; older files as before", async () => {
    const { brotliCompressSync } = await import("node:zlib");
    const { modelDelivery, viewerFileBytes } = await import("../../src/files/model-delivery.js");
    const raw = Buffer.from("raw fragments ".repeat(500));
    const stored = brotliCompressSync(raw);
    const format = { encoding: "br" as const, size: raw.length };
    const br = modelDelivery(format, stored.length, "gzip, br");
    expect(br).toMatchObject({ encoding: "br", decodedSize: raw.length, contentLength: stored.length });
    const plain = modelDelivery(format, stored.length, "gzip");
    expect(plain).toMatchObject({ encoding: "identity", decodedSize: raw.length, contentLength: raw.length });
    const chunks: Buffer[] = [];
    for await (const c of plain.body(Readable.from([stored]))) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).equals(raw)).toBe(true);
    expect(modelDelivery(undefined, 1000, "br")).toMatchObject({ encoding: "br", decodedSize: 1000, contentLength: null });
    expect((await viewerFileBytes(stored, format)).equals(raw)).toBe(true);
    expect((await viewerFileBytes(stored, undefined)).equals(stored)).toBe(true);
  });
});
