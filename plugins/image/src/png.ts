/**
 * PNG files, read and written here and not by the browser: a canvas multiplies colours by their opacity, so what is
 * partly see-through would come back a little different at every save. What the picture is not made of, such as the size
 * it is printed at, its colour profile and its texts, is kept as it is. https://www.w3.org/TR/png-3/
 */
import { colorOf, partsOf, type Cells } from './cells';
import { checkSize, fromBase64, toBase64, type Chunk, type Pixels } from './text';

const SIGN = [137, 80, 78, 71, 13, 10, 26, 10];
/** What says something about how the pixels are stored, which is done anew. */
const OURS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'bKGD', 'hIST', 'sBIT', 'sPLT', 'tIME']);
const MOST_KEPT = 256 * 1024;

async function through(bytes: Uint8Array, by: ReadableWritablePair<Uint8Array, BufferSource>, most = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by).getReader(), parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    // A small file can hold a picture that fills the memory: what is over what it says is not read.
    if ((n += value.length) >= most) {
      void reader.cancel().catch(() => {});
      break;
    }
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) out.set(p, at), (at += p.length);
  return out;
}

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Where the seven passes of an interlaced picture start, and how far apart their pixels are. */
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

export async function decode(file: Uint8Array): Promise<Pixels> {
  if (!SIGN.every((b, i) => file[i] === b)) throw new Error('it is not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), chunks: Chunk[] = [], data: Uint8Array[] = [];
  let head: Uint8Array | undefined, palette: Uint8Array | undefined, clear: Uint8Array | undefined, kept = 0;
  for (let at = 8; at + 12 <= file.length; ) {
    const n = view.getUint32(at), type = String.fromCharCode(...file.subarray(at + 4, at + 8)), body = file.subarray(at + 8, at + 8 + n);
    if (body.length < n) throw new Error('the end of the file is missing');
    at += 12 + n;
    if (type === 'IEND') break;
    if (type === 'IHDR') head = body;
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') clear = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'acTL') throw new Error('it is an animation, and only its first picture would be left');
    else if (!OURS.has(type) && /^[a-zA-Z]{4}$/.test(type) && (kept += n) <= MOST_KEPT) chunks.push({ type, data: toBase64(body) });
  }
  if (!head || head.length < 13 || !data.length) throw new Error('it is damaged');
  const ihdr = new DataView(head.buffer, head.byteOffset), w = ihdr.getUint32(0), h = ihdr.getUint32(4), depth = head[8]!, type = head[9]!, laced = head[12] === 1;
  if (!(type in CHANNELS)) throw new Error('it is damaged');
  if (depth === 16) throw new Error('it has 16 bits for each colour, and half of that would be lost here');
  if (type === 3 && !palette) throw new Error('it is damaged');
  checkSize({ w, h });
  const bits = CHANNELS[type]! * depth, step = Math.max(1, bits >> 3), widthOf = (cols: number) => Math.ceil((cols * bits) / 8);
  const passes = laced ? PASSES.map(([x, y, dx, dy]) => ({ x, y, dx, dy, w: Math.ceil((w - x) / dx), h: Math.ceil((h - y) / dy) })).filter(p => p.w > 0 && p.h > 0) : [{ x: 0, y: 0, dx: 1, dy: 1, w, h }];
  const need = passes.reduce((n, p) => n + p.h * (1 + widthOf(p.w)), 0);
  const joined = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  data.reduce((at, d) => (joined.set(d, at), at + d.length), 0);
  const raw = await through(joined, new DecompressionStream('deflate') as ReadableWritablePair<Uint8Array, BufferSource>, need).catch(() => new Uint8Array());
  if (raw.length < need) throw new Error('it is damaged');

  const cells = new Uint32Array(w * h), top = (1 << depth) - 1;
  const see = clear && type !== 3 ? new DataView(clear.buffer, clear.byteOffset, clear.byteLength) : undefined, keys = see && see.byteLength >= CHANNELS[type]! * 2 && type < 3 ? Array.from({ length: CHANNELS[type]! }, (_, i) => see.getUint16(i * 2)) : undefined;
  let at = 0;
  for (const p of passes) {
    const wide = widthOf(p.w);
    let before: Uint8Array = new Uint8Array(wide);
    for (let y = 0; y < p.h; y++) {
      const how = raw[at]!, row = raw.subarray(at + 1, at + 1 + wide);
      at += 1 + wide;
      if (how > 4) throw new Error('it is damaged');
      if (how) for (let i = 0; i < wide; i++) {
        const a = i >= step ? row[i - step]! : 0, b = before[i]!, c = i >= step ? before[i - step]! : 0;
        row[i] = row[i]! + (how === 1 ? a : how === 2 ? b : how === 3 ? (a + b) >> 1 : paeth(a, b, c));
      }
      before = row;
      for (let x = 0; x < p.w; x++) {
        const v = depth === 8 ? row[x * step]! : (row[(x * depth) >> 3]! >> (8 - depth - ((x * depth) & 7))) & top;
        let c: number;
        if (type === 3) c = (v + 1) * 3 <= palette!.length ? colorOf(palette![v * 3]!, palette![v * 3 + 1]!, palette![v * 3 + 2]!, clear?.[v] ?? 255) : colorOf(0, 0, 0);
        else if (type === 0) c = (g => colorOf(g, g, g, keys && v === keys[0] ? 0 : 255))(Math.round((v * 255) / top));
        else if (type === 4) c = colorOf(v, v, v, row[x * step + 1]!);
        else {
          const g = row[x * step + 1]!, b = row[x * step + 2]!;
          c = colorOf(v, g, b, type === 6 ? row[x * step + 3]! : keys && v === keys[0] && g === keys[1] && b === keys[2] ? 0 : 255);
        }
        cells[(p.y + y * p.dy) * w + p.x + x * p.dx] = c;
      }
    }
  }
  return { w, h, cells, chunks };
}

let table: Uint32Array | undefined;
function crc(b: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  let c = 0xffffffff;
  for (const x of b) c = table[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length), v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)));
  return out;
}

/** The rows as a PNG holds them: each by the filter that leaves the smallest numbers, which then pack best. */
function filtered({ w, h, cells }: { w: number; h: number; cells: Cells }, step: 3 | 4): Uint8Array {
  const wide = w * step, out = new Uint8Array(h * (wide + 1));
  let before = new Uint8Array(wide), row = new Uint8Array(wide);
  const tries = Array.from({ length: 5 }, () => new Uint8Array(wide));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) partsOf(cells[y * w + x]!).forEach((v, i) => i < step && (row[x * step + i] = v));
    let best = 0, least = Infinity;
    tries.forEach((t, how) => {
      let sum = 0;
      for (let i = 0; i < wide; i++) {
        const a = i >= step ? row[i - step]! : 0, b = before[i]!, c = i >= step ? before[i - step]! : 0;
        const v = (t[i] = row[i]! - (how === 1 ? a : how === 2 ? b : how === 3 ? (a + b) >> 1 : how === 4 ? paeth(a, b, c) : 0)), d = v & 255;
        sum += d < 128 ? d : 256 - d;
      }
      if (sum < least) (least = sum), (best = how);
    });
    out[y * (wide + 1)] = best;
    out.set(tries[best]!, y * (wide + 1) + 1);
    [before, row] = [row, before];
  }
  return out;
}

/** With an opacity only if something in it can be seen through. */
export async function encode(p: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  checkSize(p);
  const step = p.cells.some(c => c >>> 24 !== 255) ? 4 : 3, head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, p.w);
  v.setUint32(4, p.h);
  head[8] = 8;
  head[9] = step === 4 ? 6 : 2;
  const body = await through(filtered(p, step), new CompressionStream('deflate') as ReadableWritablePair<Uint8Array, BufferSource>);
  // A profile has to be before the pixels, and the others may be.
  const parts = [Uint8Array.from(SIGN), chunk('IHDR', head), ...(p.chunks ?? []).map(c => chunk(c.type, fromBase64(c.data))), chunk('IDAT', body), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  parts.reduce((at, x) => (out.set(x, at), at + x.length), 0);
  return out;
}
