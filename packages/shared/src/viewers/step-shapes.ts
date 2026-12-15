/**
 * Shape fingerprints read straight from the IFC (STEP) text (format 2, jobs/ifc-worker.ts).
 *
 * Format 1 read every geometry entity through web-ifc's GetLine, which builds a JavaScript object for
 * every number: a Revit export with 34 million coordinates spent ~75 s of a 4.5 min conversion there.
 * Here the file is scanned once for where each entity's text is, and a fingerprint hashes the entity's
 * own text with:
 * - references (#123) replaced by the fingerprints of what they point at (express ids left out),
 * - numbers parsed and rounded to 1e-6 (so 1. and 1.0, or 0.30000000001 and 0.3, are the same),
 * - white space and comments outside strings left out.
 * A re-export of an unchanged model (other express ids, other number formatting) gives the same
 * fingerprints. Pure (no Node APIs): the caller reads the file and supplies the digest.
 */

/** Reads `size` bytes at `offset` (fewer at the end of the file). */
export type ReadAt = (offset: number, size: number) => Uint8Array;

const HASH = 0x23; // #
const EQ = 0x3d; // =
const SEMI = 0x3b; // ;
const QUOTE = 0x27; // '
const SLASH = 0x2f; // /
const STAR = 0x2a; // *

function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
}
function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

/**
 * Where each entity instance's text is: from after "#id=" to before its ";". Built in one pass over
 * the file (strings and comments are skipped, an entity may span several lines).
 */
export class StepLines {
  private constructor(
    private readonly read: ReadAt,
    private readonly start: Float64Array,
    private readonly length: Float64Array,
  ) {}

  /**
   * Scans the file. `maxId`: the highest express id (web-ifc GetMaxExpressID); entities with a higher
   * id are not indexed. `chunk`: bytes read at a time.
   */
  static scan(read: ReadAt, maxId: number, chunk = 4 * 1024 * 1024): StepLines {
    const start = new Float64Array(maxId + 1).fill(-1);
    const length = new Float64Array(maxId + 1);
    // 0 between statements, 1 reading an id after "#", 2 inside an entity, 3 inside another statement.
    let state = 0;
    let inString = false;
    let inComment = false;
    let prev = 0;
    let id = 0;
    let bodyStart = 0;
    let offset = 0;
    for (;;) {
      const buf = read(offset, chunk);
      if (!buf.length) break;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i]!;
        const pos = offset + i;
        if (inComment) {
          if (prev === STAR && c === SLASH) {
            inComment = false;
            prev = 0;
            continue;
          }
          prev = c;
          continue;
        }
        if (inString) {
          if (c === QUOTE) inString = false;
          prev = c;
          continue;
        }
        if (c === STAR && prev === SLASH) {
          inComment = true;
          prev = 0;
          continue;
        }
        if (state === 0) {
          if (c === HASH) {
            state = 1;
            id = 0;
          } else if (!isSpace(c) && c !== SLASH) state = 3;
        } else if (state === 1) {
          if (isDigit(c)) id = id * 10 + (c - 0x30);
          else if (c === EQ) {
            state = 2;
            bodyStart = pos + 1;
          } else if (!isSpace(c)) state = 3;
        } else if (c === QUOTE) inString = true;
        else if (c === SEMI) {
          if (state === 2 && id <= maxId) {
            start[id] = bodyStart;
            length[id] = pos - bodyStart;
          }
          state = 0;
        }
        prev = c;
      }
      offset += buf.length;
    }
    return new StepLines(read, start, length);
  }

  /** The entity's text after "#id=" (type name and arguments), null when there is no such entity. */
  text(id: number): Uint8Array | null {
    if (id < 0 || id >= this.start.length) return null;
    const s = this.start[id]!;
    if (s < 0) return null;
    const n = this.length[id]!;
    const out = this.read(s, n);
    return out.length === n ? out : null;
  }
}

/** Growable byte buffer the normalised entity text is written into. */
class Bytes {
  buf = new Uint8Array(1024);
  view = new DataView(this.buf.buffer);
  n = 0;
  private room(k: number) {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  byte(c: number) {
    this.room(1);
    this.buf[this.n++] = c;
  }
  number(v: number) {
    this.room(9);
    this.buf[this.n++] = 0x01; // tag: never a printable STEP character
    this.view.setFloat64(this.n, v, true);
    this.n += 8;
  }
  text(s: string) {
    this.room(s.length + 2);
    this.buf[this.n++] = 0x02;
    for (let k = 0; k < s.length; k++) this.buf[this.n++] = s.charCodeAt(k) & 0xff;
    this.buf[this.n++] = 0x03;
  }
  bytes(): Uint8Array {
    return this.buf.subarray(0, this.n);
  }
}

/** Parses the STEP number at `i` (digits, sign, point, exponent); returns its value and end. */
function readNumber(b: Uint8Array, i: number): [number, number] {
  let k = i;
  let sign = 1;
  if (b[k] === 0x2d) {
    sign = -1;
    k++;
  } else if (b[k] === 0x2b) k++;
  let mant = 0;
  let digits = 0;
  let scale = 0;
  while (k < b.length && isDigit(b[k]!)) {
    if (digits < 17) {
      mant = mant * 10 + (b[k]! - 0x30);
      if (mant) digits++;
    } else scale++;
    k++;
  }
  if (b[k] === 0x2e) {
    k++;
    while (k < b.length && isDigit(b[k]!)) {
      if (digits < 17) {
        mant = mant * 10 + (b[k]! - 0x30);
        if (mant) digits++;
        scale--;
      }
      k++;
    }
  }
  if (b[k] === 0x45 || b[k] === 0x65) {
    let e = 0;
    let es = 1;
    let j = k + 1;
    if (b[j] === 0x2d) {
      es = -1;
      j++;
    } else if (b[j] === 0x2b) j++;
    if (j < b.length && isDigit(b[j]!)) {
      while (j < b.length && isDigit(b[j]!)) e = e * 10 + (b[j++]! - 0x30);
      scale += es * e;
      k = j;
    }
  }
  const v = sign * (scale >= 0 ? mant * 10 ** scale : mant / 10 ** -scale);
  return [v, k];
}

/**
 * Fingerprints of shape entities (an element's Representation and everything it references),
 * memoised per entity. `digest` hashes a byte string to a short text (sha256 / base64url / 16 in the
 * worker).
 */
export class StepShapeHasher {
  private readonly memo = new Map<number, string>();

  constructor(
    private readonly lines: StepLines,
    private readonly digest: (bytes: Uint8Array) => string,
    /** Memoised entities kept at most (the memo is cleared beyond, like format 1). */
    private readonly memoLimit = 500_000,
  ) {}

  /** Fingerprint of an entity; "" when it is missing or nested deeper than 64 levels. */
  shape(id: number, depth = 0): string {
    const hit = this.memo.get(id);
    if (hit !== undefined) return hit;
    if (depth > 64 || id <= 0) return "";
    const b = this.lines.text(id);
    if (!b) return "";
    const out = new Bytes();
    let inString = false;
    // Previous significant byte outside strings: a number only starts after "(", "," or "=".
    let prev = 0;
    for (let i = 0; i < b.length; ) {
      const c = b[i]!;
      if (inString) {
        out.byte(c);
        if (c === QUOTE) inString = false;
        i++;
        continue;
      }
      if (c === QUOTE) {
        inString = true;
        out.byte(c);
        prev = c;
        i++;
        continue;
      }
      if (isSpace(c)) {
        i++;
        continue;
      }
      if (c === SLASH && b[i + 1] === STAR) {
        const end = indexOfCommentEnd(b, i + 2);
        i = end;
        continue;
      }
      if (c === HASH && isDigit(b[i + 1] ?? 0)) {
        let ref = 0;
        let k = i + 1;
        while (k < b.length && isDigit(b[k]!)) ref = ref * 10 + (b[k++]! - 0x30);
        out.text(this.shape(ref, depth + 1));
        prev = 0x30;
        i = k;
        continue;
      }
      const numberStart = (isDigit(c) || ((c === 0x2d || c === 0x2b) && (isDigit(b[i + 1] ?? 0) || b[i + 1] === 0x2e))) && (prev === 0x28 || prev === 0x2c || prev === 0);
      if (numberStart) {
        const [v, end] = readNumber(b, i);
        out.number(Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);
        prev = 0x30;
        i = end;
        continue;
      }
      out.byte(c);
      prev = c;
      i++;
    }
    const h = this.digest(out.bytes());
    if (this.memo.size > this.memoLimit) this.memo.clear();
    this.memo.set(id, h);
    return h;
  }
}

function indexOfCommentEnd(b: Uint8Array, from: number): number {
  for (let k = from; k + 1 < b.length; k++) if (b[k] === STAR && b[k + 1] === SLASH) return k + 2;
  return b.length;
}
