// PROTOTYPE: the same test document for both libraries.
import type { Json } from '@chimerikal/plugin-api';
import { IMG } from './engine';
type Span = string | { b: string } | { i: string } | { img: string };
type Block = { h: number; t: Span[] } | { p: Span[] } | { ul: Span[][] } | { grid: string[][] };
export const SAMPLE: Block[] = [
  { h: 1, t: ['A flowing document'] },
  { p: ['Plain text with ', { b: 'bold' }, ', ', { i: 'italic' }, ' and an inline image ', { img: 'A sun on blue' }, ' in the line.'] },
  { p: ['שלום עולם, this is עברית with English.'] },
  { p: ['مرحبا بالعالم ١٢٣'] },
  { p: ['日本語の入力を確かめる。'] },
  { ul: [['First point'], ['Second point']] },
  { grid: [['Item', 'Cost'], ['Paper', '12'], ['Ink', '30']] },
  { p: ['After the grid.'] },
];
const words = 'the flowing text of a long report goes on and on with many words that say very little but fill the page well enough to measure typing in it'.split(' ');
export const BIG: Block[] = Array.from({ length: 560 }, (_, n): Block => {
  if (n % 28 === 0) return { h: 2, t: [`Section ${n / 28 + 1}`] };
  if (n % 28 === 14) return { grid: Array.from({ length: 6 }, (_, r) => Array.from({ length: 4 }, (_, c) => `${n}.${r}.${c}`)) };
  return { p: [Array.from({ length: 48 }, (_, i) => words[(i * 7 + n) % words.length]).join(' ') + '. ', { b: 'Bold end.' }] };
});
export function forPM(blocks: Block[]): Json {
  const inl = (s: Span): Json => (typeof s === 'string' ? { type: 'text', text: s } : 'b' in s ? { type: 'text', text: s.b, marks: [{ type: 'strong' }] } : 'i' in s ? { type: 'text', text: s.i, marks: [{ type: 'em' }] } : { type: 'image', attrs: { src: IMG, alt: s.img } });
  return { type: 'doc', content: blocks.map((b): Json => 'h' in b ? { type: 'heading', attrs: { level: b.h }, content: b.t.map(inl) } : 'p' in b ? { type: 'paragraph', content: b.p.map(inl) } : 'ul' in b ? { type: 'bullet_list', content: b.ul.map(t => ({ type: 'list_item', content: [{ type: 'paragraph', content: t.map(inl) }] })) } : { type: 'grid', attrs: { rows: b.grid } }) };
}
export function forLex(blocks: Block[]): Json {
  const text = (t: string, format = 0): Json => ({ type: 'text', version: 1, text: t, format, style: '', mode: 'normal', detail: 0 });
  const inl = (s: Span): Json => (typeof s === 'string' ? text(s) : 'b' in s ? text(s.b, 1) : 'i' in s ? text(s.i, 2) : { type: 'image', version: 1, src: IMG, alt: s.img });
  const el = (type: string, children: Json[], more: object = {}): Json => ({ type, version: 1, children, direction: null, format: '', indent: 0, ...more }) as Json;
  return { root: el('root', blocks.map(b => 'h' in b ? el('heading', b.t.map(inl), { tag: `h${b.h}` }) : 'p' in b ? el('paragraph', b.p.map(inl), { textFormat: 0, textStyle: '' }) : 'ul' in b ? el('list', b.ul.map((t, i) => el('listitem', t.map(inl), { value: i + 1 })), { listType: 'bullet', start: 1, tag: 'ul' }) : { type: 'grid', version: 1, rows: b.grid })) };
}
