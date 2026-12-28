/**
 * Rich Text as a Markdown file: a plain kind of Document, so its file is its text and nothing else. What the text means
 * is read from it (page.ts) for the Outliner, Properties and the Text Editor, and never stored.
 */
import type { DocumentFormat, DocumentKind, FormatHost, Json, PropertyPanel } from '@chimerikal/plugin-api';
import type { Node as PMNode } from 'prosemirror-model';
import { addressOf, plainText, readHtml, writeHtml, writeMarkdown } from './formats';
import { IMAGE_TYPES, describe, headings, images, isAttachment, numberedLists, outline, parse, WRAPS } from './model';
import { fileOf, pageOf, placeOf, previewOf, rewrite, sectionAt } from './page';
import { TEXT, placeIn, shown, textKind, textOf, typed } from './text';

export const MARKDOWN = 'markdown';
/** A Text whose name says so is one too: a file that was open before there was this kind, or that was renamed. */
export const isMarkdown = (info: { kind: string; name: string } | undefined) => !!info && (info.kind === MARKDOWN || (info.kind === TEXT && /\.(md|markdown)$/i.test(info.name)));

export const richIn = (data: Json | undefined): PMNode => pageOf(shown(textOf(data))).doc;
const known = new WeakMap<PMNode, Json>();
const jsonOf = (data: Json | undefined): Json => {
  const doc = richIn(data);
  return known.get(doc) ?? (known.set(doc, doc.toJSON() as Json), known.get(doc)!);
};
/** The data after its Rich Text was changed: the same file, with the edit in it. */
export function edit(data: Json | undefined, now: PMNode): string {
  const was = textOf(data), text = shown(was), next = rewrite(text, now);
  return next === text ? was : typed(was, next);
}
/** The same for one value in it, by its JSON Pointer in the Rich Text. */
export function setIn(data: Json | undefined, path: string, value: Json): string {
  const all = structuredClone(jsonOf(data)), keys = path.split('/').slice(1), last = keys.pop()!;
  const at = keys.reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], all) as Record<string, Json> | undefined;
  if (!at || typeof at !== 'object') throw new Error('That is not in the text any more.');
  at[last] = value;
  return edit(data, parse(all));
}

export const markdownKind: DocumentKind = {
  id: MARKDOWN,
  create: () => ({ text: '' }),
  items: d => outline(jsonOf(d)),
  itemName: (d, item) => (j => headings(j).find(h => h.item === item)?.text ?? images(j).find(p => p.item === item)?.name ?? (numberedLists(j).includes(item) ? WRAPS.numbers : undefined))(jsonOf(d)),
  describe(d, item): PropertyPanel[] {
    const json = jsonOf(d), value = (path: string) => path.split('/').slice(1).reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], json) as Json;
    // What is changed there goes in the text of the file.
    const panels = describe(json, item).map(p => ({ ...p, fields: p.fields.map(({ path, ...f }) => (path === undefined ? f : { ...f, value: value(path) ?? null, command: { id: 'text.set', arg: 'value', args: { path, label: `Change ${f.label}` } } })) }));
    if (item === undefined) panels[0]!.fields.push(...textKind.describe!(d).flatMap(p => p.fields.filter(f => f.command)));
    return panels;
  },
  custom: (_d, item) => (item === undefined ? '/beside/properties' : undefined),
  place(d, item) {
    const text = textOf(d), at = placeOf(shown(text), item);
    return at && { from: placeIn(text, at.from), to: placeIn(text, at.to) };
  },
  itemAt: (d, at) => (t => sectionAt(shown(t), shown(t.slice(0, at)).length))(textOf(d)),
};

/** The pictures beside a file that is imported come with it, under names of their own. */
async function bring(text: string, host: FormatHost): Promise<string> {
  const doc = pageOf(shown(text)).doc, refs = new Map<string, string | undefined>();
  doc.descendants(n => void (n.type.name === 'image' && isAttachment(n.attrs.src) && refs.set(n.attrs.src, undefined)));
  for (const src of refs.keys()) {
    const file = await host.beside(addressOf(src));
    if (file && IMAGE_TYPES.includes(file.type)) refs.set(src, await host.keep(file, file.name));
  }
  const left = [...refs.values()].filter(r => !r).length;
  if (left) host.warn(`${left === 1 ? '1 image was' : `${left} images were`} not there. Images beside a file come along when they are dropped with it, or in the same folder.`);
  if (left === refs.size) return text;
  const json = structuredClone(doc.toJSON()) as Json;
  const walk = (n: Json) => {
    const x = n as { type?: string; attrs?: { src: string }; content?: Json[] };
    if (x.type === 'image') x.attrs!.src = refs.get(x.attrs!.src) ?? x.attrs!.src;
    x.content?.forEach(walk);
  };
  walk(json);
  return edit({ text }, parse(json));
}

const previewed = (d: { data: Json }) => previewOf(shown(textOf(d.data)));
export const markdownFormats: DocumentFormat[] = [
  {
    id: 'markdown.file',
    read: async (f, host) => ({ text: await bring(await host.text(f), host) }),
    // The file itself, or where it has pictures, one that has them inside.
    async write(d, host) {
      const doc = richIn(d.data);
      let any = false;
      doc.descendants(n => void (any ||= n.type.name === 'image' && isAttachment(n.attrs.src)));
      return any ? writeMarkdown({ data: doc.toJSON() as Json }, host) : textOf(d.data);
    },
  },
  {
    id: 'markdown.html',
    read: async (f, host) => ({ text: fileOf(parse(await readHtml(f, host))) }),
    write: (d, host) => writeHtml({ name: d.name, data: previewed(d).toJSON() as Json }, host),
  },
  { id: 'markdown.text', write: async d => `${plainText(previewed(d))}\n` },
];
