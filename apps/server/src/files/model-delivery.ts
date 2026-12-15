import { pipeline, type Readable } from "node:stream";
import { brotliDecompress, constants, createBrotliCompress, createBrotliDecompress, createGzip } from "node:zlib";
import { promisify } from "node:util";
import type { ViewerFileFormat } from "@sitekeep/shared";

/**
 * Viewer models (That Open Fragments) are stored deflated, but with a 32 KB window: a fast second
 * pass with a long window still takes about a third off (measured on a 29 MB derivative of a Revit
 * model: brotli q3 19.98 MB in ~0.35 s, gzip level 1 19.6 MB in ~0.6 s on one core). The browser
 * decodes it on the fly, so the download shrinks and nothing else changes.
 */
export type ModelEncoding = "br" | "gzip" | "identity";

/** The encoding to send for an Accept-Encoding header: brotli, else gzip, else none. */
export function modelEncoding(acceptEncoding: string | string[] | undefined): ModelEncoding {
  const header = (Array.isArray(acceptEncoding) ? acceptEncoding.join(",") : acceptEncoding ?? "").toLowerCase();
  const accepted = new Map<string, number>();
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (!name) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    accepted.set(name.trim(), q ? Number(q.slice(2)) : 1);
  }
  const ok = (name: string) => (accepted.get(name) ?? 0) > 0;
  if (ok("br")) return "br";
  if (ok("gzip")) return "gzip";
  return "identity";
}

/**
 * The stored model stream, compressed for the encoding. A read error ends the response (the
 * compressor is destroyed with it), so the browser sees a failed download, not a short model.
 */
export function encodeModel(stream: Readable, encoding: ModelEncoding, size: number): Readable {
  if (encoding === "identity") return stream;
  const compressor =
    encoding === "br"
      ? createBrotliCompress({
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 3,
            // 16 MB window (the most a browser accepts): repeats far apart are what is left to take out.
            [constants.BROTLI_PARAM_LGWIN]: 24,
            [constants.BROTLI_PARAM_SIZE_HINT]: size,
          },
        })
      : createGzip({ level: 1 });
  pipeline(stream, compressor, () => undefined);
  return compressor;
}

export interface ModelDelivery {
  encoding: ModelEncoding;
  /** Bytes of the model the browser ends up with. */
  decodedSize: number;
  /** Bytes on the wire when known up front (null: compressed on the fly). */
  contentLength: number | null;
  body(stored: Readable): Readable;
}

/**
 * How to send a stored viewer file. Stored as brotli (IfcSummary.viewerFile, since 12.2026): as is
 * to a browser that accepts br, decoded for one that does not. Older, deflated files: compressed on
 * the fly as above (or sent as stored).
 */
export function modelDelivery(format: ViewerFileFormat | undefined, storedSize: number, acceptEncoding: string | string[] | undefined): ModelDelivery {
  const wanted = modelEncoding(acceptEncoding);
  if (format?.encoding === "br") {
    if (wanted === "br") return { encoding: "br", decodedSize: format.size, contentLength: storedSize, body: (stored) => stored };
    return {
      encoding: "identity",
      decodedSize: format.size,
      contentLength: format.size,
      body: (stored) => {
        const decoder = createBrotliDecompress();
        pipeline(stored, decoder, () => undefined);
        return decoder;
      },
    };
  }
  return {
    encoding: wanted,
    decodedSize: storedSize,
    contentLength: wanted === "identity" ? storedSize : null,
    body: (stored) => encodeModel(stored, wanted, storedSize),
  };
}

const brotliDecompressAsync = promisify(brotliDecompress);

/** The Fragments bytes of a stored viewer file (decoded when stored as brotli), for server-side readers. */
export async function viewerFileBytes(stored: Buffer, format: ViewerFileFormat | undefined): Promise<Buffer> {
  return format?.encoding === "br" ? brotliDecompressAsync(stored) : stored;
}
