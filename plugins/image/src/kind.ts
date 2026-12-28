/**
 * The Image: a Document whose file is a PNG. In the app it is text (text.ts), so that a stroke is a small change to it, and
 * the file is read and written by png.ts. It offers one picture, itself, with one layer of colours.
 */
import type { DocumentFormat, DocumentKind, DocumentTemplate, Json } from '@chimerikal/plugin-api';
import { colorOf, resized, type Point } from './cells';
import { decode, encode } from './png';
import { MOST, read, repaint, textOf, type Pixels } from './text';

/** The last few pictures that were read: a stroke needs the one before it, and the one it makes. */
const known: { text: string; pixels: Pixels }[] = [];
const keep = (text: string, pixels: Pixels) => {
  known.unshift({ text, pixels });
  known.length = Math.min(known.length, 4);
  return pixels;
};
const textIn = (data: Json) => (data && typeof data === 'object' && !Array.isArray(data) && typeof data.text === 'string' ? data.text : '');
export function pixelsOf(data: Json): Pixels {
  const text = textIn(data);
  return known.find(k => k.text === text)?.pixels ?? keep(text, read(text));
}
const safely = (data: Json) => {
  try {
    return pixelsOf(data);
  } catch {
    return undefined;
  }
};

export const blankImage = (w: number, h = w): Json => ({ text: textOf({ w, h, cells: new Uint32Array(w * h) }) });

export const LAYER = 'pixels';
export const imageKind: DocumentKind = {
  id: 'image',
  create: () => blankImage(64),
  describe(data, item) {
    const p = item === undefined ? safely(data) : undefined;
    if (!p) return [];
    const side = (label: string, value: number, arg: string, other: string) => ({ label, value, type: 'number' as const, unit: 'px', min: 1, max: 8192, whole: true, command: { id: 'image.size', arg }, description: `Adds or cuts off pixels at the ${other}. Nothing is stretched.` });
    return [{ title: 'Image', fields: [side('Width', p.w, 'width', 'right'), side('Height', p.h, 'height', 'bottom')] }];
  },
  custom: (_data, item) => (item === undefined ? '/beside/properties' : undefined),
  file: { read: async bytes => textOf(await decode(bytes)), write: text => encode(pixelsOf({ text })) },
  pictures: {
    list: data => (safely(data) ? [{ item: '', name: 'Image' }] : []),
    get(data, item) {
      const p = item === '' ? safely(data) : undefined;
      return p && { width: p.w, height: p.h, layers: [{ id: LAYER, name: 'Image', cells: p.cells }] };
    },
    paint(data, _item, _layer, cells) {
      const was = pixelsOf(data), text = repaint(textIn(data), cells);
      keep(text, { ...was, cells });
      return { ...(data as { [key: string]: Json }), text };
    },
  },
};

/** The data with other edges. */
export function sized(data: Json, w: number, h: number, from: Point = [0, 0]): Json {
  const p = pixelsOf(data);
  return { ...(data as { [key: string]: Json }), text: textOf({ ...p, w, h, cells: resized(p.cells, p, { w, h }, from) }) };
}

/** A picture of any type the browser reads, as pixels; smaller, if it has more than can be edited. */
export async function pixelsFrom(file: Blob, most = MOST): Promise<{ pixels: Pixels; was?: { w: number; h: number } }> {
  const map = await createImageBitmap(file).catch(() => undefined);
  if (!map) throw new Error('it is damaged, or not a picture this app can read');
  const { width, height } = map, by = Math.min(1, Math.sqrt(most / (width * height))), w = Math.max(1, Math.floor(width * by)), h = Math.max(1, Math.floor(height * by));
  const canvas = new OffscreenCanvas(w, h), draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.imageSmoothingQuality = 'high';
  draw.drawImage(map, 0, 0, w, h);
  map.close();
  const cells = new Uint32Array(w * h), px = draw.getImageData(0, 0, w, h).data;
  for (let i = 0; i < cells.length; i++) cells[i] = colorOf(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!, px[i * 4 + 3]!);
  return { pixels: { w, h, cells }, ...(by < 1 ? { was: { w: width, h: height } } : {}) };
}

export const formats: DocumentFormat[] = [
  { id: 'image.png', read: async file => ({ text: textOf(await decode(new Uint8Array(await file.arrayBuffer()))) }) },
  {
    id: 'image.other',
    async read(file, host) {
      const { pixels, was } = await pixelsFrom(file);
      if (was) host.warn(`It was made smaller, from ${was.w} × ${was.h} to ${pixels.w} × ${pixels.h} pixels.`);
      return { text: textOf(pixels) };
    },
  },
];

export const templates: DocumentTemplate[] = [32, 256, 1024].map(n => ({ id: `image.${n}`, data: () => blankImage(n) }));
