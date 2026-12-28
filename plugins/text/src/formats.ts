/**
 * A Rich Text Document from and to Markdown, HTML and plain text. This module is loaded the first time one is needed.
 *
 * Markdown is read by way of HTML, which it may hold, so there is one reader for both. It works on a document that is
 * never shown: nothing in it runs, and nothing it points to is loaded. Pictures inside the file, and those that came with it,
 * become attachments; one that is somewhere else becomes a link to it.
 */
import type { FormatHost, Json } from '@chimerikal/plugin-api';
import MarkdownIt from 'markdown-it';
import { MarkdownSerializer, defaultMarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown';
import { DOMParser as BlockParser, DOMSerializer, type Node as PMNode } from 'prosemirror-model';
import { IMAGE_TYPES, changedBlocks, isAttachment, parse, safeHref, schema } from './model';

const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---- pictures inside a file ----

/** A `data:` address as a file, or undefined if it is not a picture we can show. */
export function pictureIn(url: string): Blob | undefined {
  const m = /^data:([^,;]*)((?:;[^,;]*)*),/i.exec(url);
  const type = m?.[1]!.trim().toLowerCase();
  if (!m || !type || !IMAGE_TYPES.includes(type)) return undefined;
  try {
    const body = decodeURIComponent(url.slice(m[0].length));
    if (!/;\s*base64\s*$/i.test(m[2]!)) return new Blob([body], { type });
    const bin = atob(body.replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.length ? new Blob([bytes], { type }) : undefined;
  } catch {
    return undefined;
  }
}

async function dataUrl(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${file.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

/** More than this inside one file is more text than a browser can hold at once. */
const MOST = 350e6;

/** Every picture a Document shows, by reference, ready to go inside a file: once, or each time it is shown (`again`). */
async function picturesOf(doc: PMNode, host: FormatHost, again = false): Promise<Map<string, string>> {
  const refs = new Map<string, number>();
  doc.descendants(n => void (n.type.name === 'image' && isAttachment(n.attrs.src) && refs.set(n.attrs.src, again ? (refs.get(n.attrs.src) ?? 0) + 1 : 1)));
  const out = new Map<string, string>();
  let size = 0;
  for (const [ref, times] of refs) {
    const file = await host.attachment(ref).catch(() => undefined);
    if (!file) continue;
    size += file.size * times;
    if (size > MOST) throw new Error(`its images are too large to go inside one file (more than ${MOST / 1e6} MB).`);
    out.set(ref, await dataUrl(file));
  }
  if (out.size < refs.size) host.warn(`${many(refs.size - out.size, 'image was', 'images were')} not found, so only the description is there.`);
  return out;
}

// ---- reading ----

/** What stands in the place of a picture that cannot be had: a link to it, or its description. */
function without(dom: Document, img: Element) {
  const src = img.getAttribute('src') ?? '';
  const text = (img.getAttribute('alt') ?? '').trim() || (/^data:/i.test(src) ? '' : src.split(/[?#]/)[0]!.split('/').pop()) || 'image';
  const href = /^data:/i.test(src) || img.closest('a') ? undefined : safeHref(src);
  const instead = dom.createElement(href ? 'a' : 'span');
  if (href) instead.setAttribute('href', href);
  instead.textContent = text;
  img.replaceWith(instead);
}

async function bringPictures(dom: Document, host: FormatHost) {
  let left = 0, near = false;
  for (const img of dom.querySelectorAll('img')) {
    // Only the references made here count, never ones the file came with.
    img.removeAttribute('data-attachment');
    const src = img.getAttribute('src') ?? '';
    const alt = (img.getAttribute('alt') ?? '').trim();
    const inside = pictureIn(src);
    const beside = inside || !src ? undefined : await host.beside(src);
    if (inside || (beside && IMAGE_TYPES.includes(beside.type))) {
      img.setAttribute('data-attachment', await host.keep((inside ?? beside)!, beside?.name ?? `${alt.slice(0, 40) || 'image'}.`));
      continue;
    }
    left++;
    near ||= !!src && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src);
    without(dom, img);
  }
  if (left) host.warn(`${many(left, 'image is', 'images are')} not inside the file, so ${left === 1 ? 'a link stands in its place' : 'links stand in their place'}.`);
  if (near) host.warn('Images beside a file come along when they are dropped with it, or in the same folder.');
}

/** Tables of data become text in columns, until a Rich Text can hold grids. One that only lays out a page is left to fall apart. */
function tablesAsText(dom: Document, host?: FormatHost) {
  let kept = 0;
  for (const table of dom.querySelectorAll('table')) {
    if (table.querySelector('table, ul, ol, pre, blockquote') || table.parentElement?.closest('table')) continue;
    const rows = [...table.rows].map(r => [...r.cells].map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')));
    const width = Math.max(0, ...rows.map(r => r.length));
    if (width < 2 || rows.length < 2) continue;
    const wide = Array.from({ length: width }, (_, i) => Math.min(60, Math.max(3, ...rows.map(r => r[i]?.length ?? 0))));
    const line = (cells: string[]) => `| ${wide.map((w, i) => (cells[i] ?? '').padEnd(w)).join(' | ')} |`;
    const pre = dom.createElement('pre');
    pre.textContent = [line(rows[0]!), line(wide.map(w => '-'.repeat(w))), ...rows.slice(1).map(line)].join('\n');
    const caption = table.caption?.textContent?.trim();
    if (caption) table.before(Object.assign(dom.createElement('p'), { textContent: caption }));
    table.replaceWith(pre);
    kept++;
  }
  if (kept) host?.warn(`${many(kept, 'table is', 'tables are')} there as plain text.`);
}

/** A list item of a Rich Text starts with a paragraph. Give one that starts with something else an empty one, so that it stays where it is. */
function startItems(dom: Document) {
  for (const li of dom.querySelectorAll('li')) {
    let first: Node | undefined = li;
    do first = [...first.childNodes].find(n => n.nodeType === 1 || (n.nodeType === 3 && n.textContent!.trim()));
    while (first && /^(div|section|article|main|header|figure)$/i.test(first.nodeName));
    if (first && /^(ul|ol|blockquote|pre|hr|h[1-6])$/i.test(first.nodeName)) li.prepend(dom.createElement('p'));
  }
}

export async function fromHtml(html: string, host: FormatHost): Promise<Json> {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  tablesAsText(dom, host);
  startItems(dom);
  await bringPictures(dom, host);
  return { content: BlockParser.fromSchema(schema).parse(dom.body).toJSON().content };
}

const md = new MarkdownIt({ html: true, linkify: true });
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
// Addresses are checked once, when the HTML is read (`safeHref`, `pictureIn`).
md.validateLink = () => true;
const normalize = md.normalizeLink;
md.normalizeLink = url => (/^(data|attachment):/i.test(url) ? url : normalize(url));
// The last line break of a code block is not part of the code.
const code = (text: string) => `<pre><code>${escapeHtml(text.replace(/\n$/, ''))}</code></pre>\n`;
md.renderer.rules.fence = md.renderer.rules.code_block = (tokens, i) => code(tokens[i]!.content);

/** The block of settings some apps put first (YAML) is not Markdown: keep it as it is. */
const FRONT = /^---\n((?:[\w-]+:.*\n|[ \t]+.*\n|- .*\n|#.*\n)+)---\n/;
function markdownToHtml(text: string) {
  const front = FRONT.exec(text);
  return (front ? code(front[1]!) : '') + md.render(front ? text.slice(front[0].length) : text);
}

export const readMarkdown = async (file: Blob, host: FormatHost): Promise<Json> => fromHtml(markdownToHtml((await host.text(file)).replace(/\r\n?/g, '\n')), host);

export const readHtml = async (file: Blob, host: FormatHost): Promise<Json> => fromHtml(await host.text(file), host);

/**
 * Plain text as Rich Text, where the user asks for it: the Markdown signs people type anyway (`#`, `-`, `**`) become
 * what they mean. Nothing typed may get lost, so every line break stays one, and what looks like HTML stays text.
 */
const typed = new MarkdownIt({ html: false, linkify: true, breaks: true });
typed.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
// These would take out what was typed: pictures from an address, definitions of links, and the signs in \\* and &amp;.
typed.disable(['image', 'reference', 'escape', 'entity']);
export const richOf = (text: string): Json => {
  const dom = new DOMParser().parseFromString(typed.render(text), 'text/html');
  tablesAsText(dom);
  startItems(dom);
  return { content: BlockParser.fromSchema(schema).parse(dom.body).toJSON().content };
};

// ---- writing ----

/** A paragraph with nothing to see: Markdown has none. */
const unseen = (n: PMNode) => n.type.name === 'paragraph' && n.children.every(c => c.type.name === 'break' || (c.isText && !c.text!.trim()));
/** What is written for a list, so that two lists in a row stay two: every other one gets another sign. */
const everyOther = (node: PMNode, parent: PMNode, index: number) => {
  let n = 0;
  for (let i = index - 1; i >= 0; i--) {
    if (parent.child(i).type === node.type) n++;
    else if (!unseen(parent.child(i))) break;
  }
  return n % 2 === 1;
};
const blank = (n: PMNode | null | undefined) => !!n && n.type.name === 'paragraph' && !n.childCount;
/** Whether an item starts with a list that starts with an empty item: three deep, `- - -` is a line across the page. */
const hollow = (parent: PMNode) => {
  const list = parent.type.name === 'item' && blank(parent.child(0)) && parent.childCount > 1 ? parent.child(1) : null;
  return list?.type.name === 'bullets' && list.child(0).childCount === 1 && blank(list.child(0).child(0));
};
/**
 * Write a list. One inside another follows its line at once, except where Markdown would take it for more of that
 * line's text: a list that starts with an empty item, or with a number other than 1.
 */
function list(s: MarkdownSerializerState, n: PMNode, indent: string, sign: (i: number) => string, from = 1) {
  const state = s as unknown as { inTightList: boolean };
  const was = state.inTightList;
  if (from !== 1 || (blank(n.child(0).child(0)) && n.child(0).childCount === 1)) state.inTightList = false;
  s.renderList(n, indent, sign);
  state.inTightList = was;
}
/** An address on its own in the text. Escaping an underscore inside it would cut it short. */
const ADDRESS = /(\bhttps?:\/\/[\w\-./?=&%#:+,@]*[\w/])/;
const href = (url: string) => url.replace(/[\s<>]/g, c => encodeURIComponent(c)).replace(/[()\\]/g, '\\$&');

/**
 * Text with a backslash before what Markdown would take for a sign. The library's own (`state.esc`) leaves out signs
 * that only count at the start or the end of a line, and those after a line break.
 */
export function escapeText(text: string, o: { start?: boolean; heading?: boolean } = {}): string {
  let t = text
    .replace(/[`*\\~[\]_]/g, (m, i: number) => (m === '_' && /\w/.test(text[i - 1] ?? '') && /\w/.test(text[i + 1] ?? '') ? m : `\\${m}`))
    // What HTML would take for a tag or a letter's name.
    .replace(/<(?=[a-z/!?])|&(?=#?\w+;)/gi, '\\$&');
  // A list, a quote, a heading, or the line below a heading or a table's first row.
  if (o.start) t = t.replace(/^(\s*)([+-](?=\s|$)|>|#{1,6}(?=\s|$)|=+\s*$|[-:|][-:|\s]*$)/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
  return o.heading ? t.replace(/(^|\s)(#+\s*)$/, '$1\\$2') : t;
}

const attribute = (s: string) => escapeHtml(String(s).replace(/\s+/g, ' ')).replace(/"/g, '&quot;');

class Writer extends MarkdownSerializer {
  /** `pictures`: their addresses by reference. Without it they are written with the references themselves. */
  constructor(private pictures?: Map<string, string>, readonly used: string[] = []) {
    const ours = defaultMarkdownSerializer;
    super(
      {
        paragraph(s, n) { s.renderInline(n); s.closeBlock(n); },
        heading(s, n) { s.write('#'.repeat(Math.min(6, Math.max(1, n.attrs.level))) + ' '); s.renderInline(n, false); s.closeBlock(n); },
        codeblock(s, n) {
          const fence = '`'.repeat(Math.max(3, ...(n.textContent.match(/`+/g) ?? []).map(x => x.length + 1)));
          s.write(`${fence}\n`);
          if (n.textContent) { s.text(n.textContent, false); s.write('\n'); }
          s.write(fence);
          s.closeBlock(n);
        },
        quote(s, n) { s.wrapBlock('> ', null, n, () => s.renderContent(n)); },
        bullets(s, n, parent, i) { const sign = everyOther(n, parent, i) !== hollow(parent) ? '* ' : '- '; list(s, n, '  ', () => sign); },
        numbers(s, n, parent, i) {
          const first = Math.min(Math.max(0, Math.trunc(n.attrs.start)), 999_999_999 - n.childCount), sign = everyOther(n, parent, i) ? ') ' : '. ';
          const wide = String(first + n.childCount - 1).length;
          list(s, n, ' '.repeat(wide + 2), k => (String(first + k) + sign).padEnd(wide + 2), first);
        },
        // Its first line may be empty only if nothing follows; a reader puts the empty paragraph back.
        item(s, n) { n.forEach((c, _, i) => { if (i || n.childCount === 1 || !blank(c)) s.render(c, n, i); }); },
        // `- ---` would be one line across the page.
        rule(s, n, parent) { s.write(parent.type.name === 'item' ? '___' : '---'); s.closeBlock(n); },
        image: (s, n) => {
          const alt = escapeText(String(n.attrs.alt).replace(/\s+/g, ' '));
          if (!this.pictures) {
            // Markdown has no word for a width, but it may hold HTML.
            if (!n.attrs.width) return s.write(`![${alt}](<${n.attrs.src}>)`);
            return s.write(`<img src="${attribute(n.attrs.src)}" alt="${attribute(n.attrs.alt)}" width="${n.attrs.width}">`);
          }
          const url = this.pictures.get(n.attrs.src);
          if (!url) return s.write(isAttachment(n.attrs.src) ? alt : `![${alt}](${href(n.attrs.src)})`);
          // The picture itself goes at the end of the file, where it is not in the way of reading.
          let at = this.used.indexOf(url) + 1;
          if (!at) at = this.used.push(url);
          s.write(`![${alt}][image${at}]`);
        },
        break(s, n, parent, i) {
          // One at the end shows nothing, and a heading is one line.
          if (parent.type.name === 'heading') return s.write('<br>');
          for (let k = i + 1; k < parent.childCount; k++) if (parent.child(k).type !== n.type) return s.write('\\\n');
        },
        text(s, n, parent, at) {
          const heading = parent.type.name === 'heading';
          const start = !heading && (at === 0 || parent.child(at - 1).type.name === 'break');
          const parts = n.text!.split(ADDRESS);
          parts.forEach((part, i) => {
            const address = i % 2 === 1 && !/(^|\W)_|_(\W|$)/.test(part);
            s.text(address ? part : escapeText(part, { start: start && i === 0, heading: heading && i === parts.length - 1 && at === parent.childCount - 1 }), false);
          });
        },
      },
      {
        bold: ours.marks.strong!,
        italic: ours.marks.em!,
        strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
        underline: { open: '<u>', close: '</u>', mixable: true },
        code: ours.marks.code!,
        link: { open: '[', close: (_s: MarkdownSerializerState, m) => `](${href(m.attrs.href)})`, mixable: true },
      },
      { hardBreakNodeName: 'break' },
    );
  }
}

export async function writeMarkdown(doc: { data: Json }, host: FormatHost): Promise<string> {
  const root = parse(doc.data);
  const w = new Writer(await picturesOf(root, host));
  const text = w.serialize(root, { tightLists: true }).trimEnd();
  return `${text}\n${w.used.length ? `\n${w.used.map((url, i) => `[image${i + 1}]: <${url}>`).join('\n')}\n` : ''}`;
}

// ---- editing a Rich Text as Markdown: the text of the Document itself, with its pictures by reference ----

export const toSource = (doc: PMNode): string => `${new Writer().serialize(doc, { tightLists: true }).trimEnd()}\n`;

function readSource(text: string): PMNode {
  const dom = new DOMParser().parseFromString(markdownToHtml(text), 'text/html');
  tablesAsText(dom);
  startItems(dom);
  for (const img of dom.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    if (isAttachment(src)) img.setAttribute('data-attachment', src);
    else without(dom, img);
  }
  return BlockParser.fromSchema(schema).parse(dom.body);
}

/**
 * The Document after its Markdown was edited. Markdown cannot say everything a Rich Text holds (an empty paragraph), so only
 * the blocks whose Markdown says something else now are read from it: the others stay as they are in `was`.
 */
export function fromSource(text: string, was: PMNode): PMNode {
  const next = readSource(text), before = readSource(toSource(was));
  const diff = changedBlocks(before, next);
  if (!diff) return was;
  // Which of its blocks each one read back is.
  const at = was.children.flatMap((n, i) => (unseen(n) ? [] : [i]));
  if (at.length !== before.childCount) return next;
  const from = diff.remove ? at[diff.at]! : diff.at ? at[diff.at - 1]! + 1 : 0;
  const end = diff.remove ? at[diff.at + diff.remove - 1]! + 1 : from;
  const blocks = [...was.children.slice(0, from), ...next.children.slice(diff.at, diff.at + diff.insert.length), ...was.children.slice(end)];
  return schema.node('doc', null, blocks.length ? blocks : [schema.node('paragraph')]);
}

/** Where each heading that is not inside something else starts in the text, in order, as in the Document. */
export function headingsIn(text: string): number[] {
  const skip = FRONT.exec(text)?.[0].length ?? 0;
  const starts = [skip];
  for (let i = text.indexOf('\n', skip); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return md.parse(text.slice(skip), {}).flatMap(k => (k.type === 'heading_open' && k.level === 0 && k.map ? [starts[k.map[0]]!] : []));
}

const PAGE = `
:root { color-scheme: light dark; }
body { max-width: 42em; margin: 2.5em auto; padding: 0 1.2em; font: 16px/1.6 system-ui, sans-serif; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.5em 0 .5em; }
img { max-width: 100%; height: auto; }
pre { padding: .8em 1em; overflow: auto; border-radius: 6px; background: #8882; }
code { font: .92em ui-monospace, Consolas, monospace; }
blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #8886; }
li > p { margin: 0; }
hr { border: 0; border-top: 1px solid #8886; margin: 2em 0; }
@media print {
  body { max-width: none; margin: 0; padding: 0; font-size: 11pt; line-height: 1.5; }
  body > :first-child { margin-top: 0; }
  p, li { orphans: 2; widows: 2; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  img { max-height: 90vh; object-fit: contain; break-inside: avoid; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`;

/** One page that needs no other file. */
export async function writeHtml(doc: { name: string; data: Json }, host: FormatHost): Promise<string> {
  const root = parse(doc.data);
  const pictures = await picturesOf(root, host, true);
  const dom = document.implementation.createHTMLDocument();
  const body = DOMSerializer.fromSchema(schema).serializeFragment(root.content, { document: dom }) as DocumentFragment;
  for (const img of body.querySelectorAll('img')) {
    const url = pictures.get(img.getAttribute('data-attachment') ?? '');
    img.removeAttribute('data-attachment');
    if (url) img.setAttribute('src', url);
    else img.replaceWith(img.getAttribute('alt') ?? '');
  }
  // Chinese, Japanese and Korean share characters but not their shapes: say which where the text shows it.
  for (const el of body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre')) {
    const lang = /[\u3041-\u30ff]/.test(el.textContent!) ? 'ja' : /[\uac00-\ud7a3]/.test(el.textContent!) ? 'ko' : undefined;
    if (lang) el.setAttribute('lang', lang);
  }
  const holder = dom.createElement('div');
  const blocks = [...body.children].map(el => (holder.replaceChildren(el), holder.innerHTML));
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>${escapeHtml(doc.name)}</title>\n<style>${PAGE}</style>\n</head>\n<body>\n${blocks.join('\n')}\n</body>\n</html>\n`;
}

/** The words, with the signs of lists and quotes, as one would type them. `addresses`: where its links go to, too. */
export function plainText(node: PMNode, addresses = false): string {
  const inline = (n: PMNode) => {
    let out = '', start = 0;
    n.children.forEach((c, i) => {
      out += c.isText ? c.text! : c.type.name === 'break' ? '\n' : c.attrs.alt ? `[${c.attrs.alt}]` : '';
      const link = addresses && c.marks.find(m => m.type.name === 'link'), next = n.maybeChild(i + 1);
      if (link && !(next && link.isInSet(next.marks))) {
        const href = String(link.attrs.href);
        if (!href.endsWith(out.slice(start))) out += ` <${href}>`;
      }
      if (!link || !next || !link.isInSet(next.marks)) start = out.length;
    });
    return out;
  };
  const under = (text: string, first: string, rest: string) => text.split('\n').map((l, i) => (i ? rest : first) + l).map(l => l.trimEnd()).join('\n');
  const block = (n: PMNode): string => {
    switch (n.type.name) {
      case 'rule': return '----------';
      case 'quote': return under(blocks(n), '> ', '> ');
      case 'bullets': return n.children.map(i => under(blocks(i), '- ', '  ')).join('\n');
      case 'numbers': return n.children.map((i, k) => { const sign = `${n.attrs.start + k}. `; return under(blocks(i), sign, ' '.repeat(sign.length)); }).join('\n');
      default: return inline(n);
    }
  };
  // A list inside a list follows its line; everything else has an empty line between.
  const blocks = (n: PMNode): string =>
    n.children.map((c, i) => (i ? (n.type.name === 'item' && /^(bullets|numbers)$/.test(c.type.name) ? '\n' : '\n\n') : '') + block(c)).join('');
  return blocks(node);
}

export const writeText = async (doc: { data: Json }): Promise<string> => `${plainText(parse(doc.data))}\n`;
