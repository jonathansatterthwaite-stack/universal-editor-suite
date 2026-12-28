import fc from 'fast-check';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import type { Node as PMNode } from 'prosemirror-model';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FormatHost, Json } from '@chimerikal/plugin-api';
import { edit, isMarkdown, markdownFormats, markdownKind, setIn } from '../src/markdown';
import { edited, parse, schema, tableEdit, textRuns, type TableDo } from '../src/model';
import { fileOf, pageOf, placeOf, previewOf, rewrite, sameItem, sectionAt } from '../src/page';

beforeAll(() => {
  const w = new JSDOM('').window;
  Object.assign(globalThis, { document: w.document, DOMParser: w.DOMParser });
});

/** Real files, as people wrote them: this app's own guide. */
const FILES = Object.values(import.meta.glob<string>('../../../docs/guide/*.md', { query: '?raw', import: 'default', eager: true })).map(t => t.replace(/\r\n/g, '\n'));

const N = schema.nodes;
const para = (text: string) => N.paragraph!.create(null, text ? schema.text(text) : null);
/** The file with one word of it another, or with blocks changed. */
const say = (text: string, from: string, to: string) => {
  const doc = pageOf(text).doc;
  const run = textRuns(doc).find(r => r.text.includes(from))!, at = run.start + run.text.indexOf(from);
  return rewrite(text, edited(doc, at, at + from.length, w => void w.run((s, d) => (d!(to ? s.tr.insertText(to) : s.tr.deleteSelection()), true))).doc);
};
const blocks = (text: string, f: (b: PMNode[]) => PMNode[]) => rewrite(text, N.doc!.create(null, f([...pageOf(text).doc.children])));

describe('a Markdown file as a Rich Text', () => {
  it('reads and writes the same thing', () => {
    for (const f of FILES) {
      const { doc } = pageOf(f);
      expect(rewrite(f, doc)).toBe(f);
      expect(pageOf(fileOf(doc)).doc.eq(doc), f.slice(0, 60)).toBe(true);
    }
  });
  it('changes only the words that were edited, and leaves how the rest is written', () => {
    const f = 'Title\n=====\n\n*   A _long_ line that __goes on__\n    in the next one, with a [link][x] and\n    <kbd>Ctrl</kbd>.\n*   two\n\n[x]: https://a.b "Its title"\n\n\n1) one\n1) two\n';
    expect(say(f, 'next', 'last')).toBe(f.replace('next', 'last'));
    expect(say(f, 'two', 'three')).toBe(f.replace('*   two', '*   three'));
    expect(say(f, 'Title', 'Name')).toBe(f.replace('Title', 'Name'));
    expect(say(f, '.', '!')).toBe(f.replace('</kbd>.', '</kbd>!'));
  });
  it('puts blocks in and takes them out, with an empty line between', () => {
    const f = '# A\ntext right below\n\n- one\n- two\n\n[x]: http://a.b\n\nend\n';
    expect(blocks(f, b => [b[0]!, para('new'), ...b.slice(1)])).toBe(f.replace('# A\n', '# A\n\nnew\n\n'));
    expect(blocks(f, b => [para('new'), ...b])).toBe(`new\n\n${f}`);
    expect(blocks(f, b => [...b, para('new')])).toBe(`${f}\nnew\n`);
    expect(blocks(f, b => b.slice(0, 3))).toBe(f.replace('\nend\n', ''));
    expect(blocks(f, b => [b[0]!, b[1]!, b[3]!])).toBe('# A\ntext right below\n\n[x]: http://a.b\n\nend\n');
    expect(blocks(f, () => [para('')])).toContain('[x]: http://a.b');
    expect(blocks('a\n', () => [para('')])).toBe('');
    expect(blocks('', () => [para('a')])).toBe('a\n');
    // An empty paragraph is nothing yet.
    expect(blocks(f, b => [b[0]!, para(''), ...b.slice(1)])).toBe(f);
  });
  it('keeps two lists apart when what was between them goes', () => {
    const f = '- a\n\nmid\n\n- b\n- c\n';
    const out = blocks(f, b => [b[0]!, b[2]!]);
    expect(out).toBe('- a\n\n* b\n* c\n');
    expect(pageOf(out).doc.childCount).toBe(2);
  });
  it('keeps a table lined up if it was, and as it is if not', () => {
    const even = '| Key    | What |\n| ------ | ---- |\n| Ctrl+A | all  |\n';
    expect(say(even, 'all', 'everything')).toBe('| Key    | What       |\n| ------ | ---------- |\n| Ctrl+A | everything |\n');
    const loose = 'Key|What\n---|:-:\nCtrl+A|*all*\nB|b\n';
    expect(say(loose, 'all', 'everything')).toBe(loose.replace('all', 'everything'));
  });
  it('shows HTML that a Rich Text has no word for as it is, and keeps it', () => {
    const f = '<p align="center">\n  <img src="a.png">\n</p>\n\n<!-- a note -->\n\n<img src="b%20c.png" alt="B" width="80">\n\nPress <kbd>Ctrl</kbd> and <b>go</b><br>on.\n';
    const { doc } = pageOf(f), kinds = doc.children.map(n => [n.type.name, n.attrs.language]);
    expect(kinds).toEqual([['codeblock', '<>'], ['codeblock', '<>'], ['paragraph', undefined], ['paragraph', undefined]]);
    expect(doc.child(2).child(0).attrs).toEqual({ src: 'attachment:b c.png', alt: 'B', width: 80 });
    expect(doc.child(3).toString()).toBe('paragraph("Press ", html, "Ctrl", html, " and ", bold("go"), break, "on.")');
    expect(say(f, 'go', 'stop')).toBe(f.replace('go', 'stop'));
    expect(say(f, 'a.png', 'z.png')).toBe(f.replace('a.png', 'z.png'));
    // To read, it is what it means.
    expect(previewOf(f).children.map(n => n.type.name)).toEqual(['paragraph', 'paragraph', 'paragraph']);
    expect(previewOf(f).child(0).child(0).attrs.src).toBe('attachment:a.png');
  });
  it('leaves the settings at the start in their place', () => {
    const f = '---\ntitle: Moons\n---\n\nText\n';
    expect(pageOf(f).doc.child(0).attrs.language).toBe('---');
    expect(say(f, 'Moons', 'Small moons')).toBe(f.replace('Moons', 'Small moons'));
    expect(say(f, 'Text', 'Words')).toBe(f.replace('Text', 'Words'));
  });
  it('knows pictures beside the file, and leaves those from the web where they are', () => {
    const f = '![a](images/my%20moon.png) ![b](https://x.y/b.png) ![c](../up.png)\n';
    expect(pageOf(f).doc.child(0).children.filter(n => n.type.name === 'image').map(n => n.attrs.src)).toEqual(['attachment:images/my moon.png', 'https://x.y/b.png', 'attachment:../up.png']);
    expect(fileOf(pageOf(f).doc)).toBe(f);
  });
  it('is never damaged by an edit, whatever is edited', () => {
    const pages = FILES.map(text => ({ text, doc: pageOf(text).doc }));
    fc.assert(
      fc.property(fc.constantFrom(...pages), fc.nat(), fc.nat(), fc.constantFrom('type', 'cut', 'new', 'bold', 'table'), fc.constantFrom('x', ' and so on', '*', '|', '- '), ({ text, doc }, a, b, what, add) => {
        const i = a % doc.childCount;
        let now: PMNode;
        if (what === 'cut') now = N.doc!.create(null, doc.children.filter((_, k) => k !== i));
        else if (what === 'new') now = N.doc!.create(null, [...doc.children.slice(0, i), para(add.trim() || 'x'), ...doc.children.slice(i)]);
        else {
          const runs = textRuns(doc), r = runs[a % runs.length]!, at = r.start + (b % (r.text.length + 1));
          if (what === 'table') now = edited(doc, at, at, w => (depth(doc, at) ? undefined : tableEdit('insert')(w))).doc;
          else now = edited(doc, at, at, w => void w.run((s, d) => (d!(what === 'type' ? s.tr.insertText(add) : s.tr.addMark(r.start, at, schema.marks.bold!.create())), true))).doc;
        }
        const out = rewrite(text, now), said = pageOf(fileOf(now)).doc;
        expect(pageOf(out).doc.eq(said), `${what} ${i}`).toBe(true);
        // What is far from it is as it was.
        const lines = text.split('\n'), after = out.split('\n');
        let s = 0, e = 0;
        while (s < lines.length && lines[s] === after[s]) s++;
        while (e < lines.length - s && lines.at(-1 - e) === after.at(-1 - e)) e++;
        const most = Math.max(...pageOf(text).pieces.map(p => p.to - p.from)) + 2;
        expect(lines.length - s - e, `${what} ${i}`).toBeLessThanOrEqual(most);
      }),
      { numRuns: 400 },
    );
  });
});
/** In a table already. */
const depth = (doc: PMNode, at: number) => Array.from({ length: doc.resolve(at).depth + 1 }, (_, d) => doc.resolve(at).node(d)).some(n => ['table', 'item', 'quote'].includes(n.type.name));

describe('places in it', () => {
  const f = 'start\n\n# One\n\ntext\n\n- a\n  # in a list\n\nTwo\n---\nmore\n';
  it('go from an Item to the text and back', () => {
    const at = placeOf(f, '/content/1')!;
    expect(f.slice(at.from, at.to)).toBe('# One');
    expect(sectionAt(f, f.indexOf('start'))).toBeUndefined();
    expect(sectionAt(f, f.indexOf('text'))).toBe('/content/1');
    expect(sectionAt(f, f.indexOf('more'))).toBe('/content/4');
    expect(placeOf(f, '/content/99')).toBeUndefined();
  });
  it('are the same in a version with something more in it', () => {
    const { doc } = pageOf(f), more = N.doc!.create(null, [para(''), para(''), ...doc.children]);
    expect(sameItem('/content/3', more, doc)).toBe('/content/1');
    expect(sameItem('/content/1', doc, more)).toBe('/content/3');
    expect(sameItem('/content/0', more, doc)).toBe('/content/0');
  });
});

describe('its Document', () => {
  const data = { text: '\ufeff# Moons\r\n\r\n![A moon](images/m-0123456789ab.png)\r\n\r\n3. three\r\n4. four\r\n' };
  const panels = (item?: string) => markdownKind.describe!(data, item);
  it('is a file that is Markdown, or a Text whose name says so', () => {
    expect([{ kind: 'markdown', name: 'x' }, { kind: 'text', name: 'a.MD' }, { kind: 'text', name: 'a.txt' }, { kind: 'richtext', name: 'a.md' }, undefined].map(isMarkdown)).toEqual([true, true, false, false, false]);
  });
  it('has its headings and pictures as Items, with Fields that change the file', () => {
    expect(markdownKind.items!(data)).toEqual([{ id: '/content/0', name: 'Moons', type: 'heading 1', holds: ['/content/2'], children: [{ id: '/content/1/content/0', name: 'A moon', type: 'image' }] }]);
    expect(panels('/content/0')[0]!.fields[0]).toMatchObject({ label: 'Text', value: 'Moons', command: { id: 'text.set', args: { path: '/content/0/content/0/text' } } });
    expect(panels()[0]!.fields.map(x => x.label)).toEqual(['Words', 'Characters', 'Headings', 'Images', 'Line endings']);
    expect(setIn(data, '/content/0/content/0/text', 'Small moons')).toBe(data.text.replace('Moons', 'Small moons'));
    expect(setIn(data, '/content/1/content/0/attrs/width', 90)).toBe(data.text.replace('![A moon](images/m-0123456789ab.png)', '<img src="images/m-0123456789ab.png" alt="A moon" width="90">'));
    expect(setIn(data, '/content/2/attrs/start', 7)).toBe(data.text.replace('3. three\r\n4. four', '7. three\r\n8. four'));
    expect(() => setIn(data, '/content/9/attrs/start', 7)).toThrow(/not in the text/);
  });
  it('has places in the file as it is, its line endings with it', () => {
    const at = markdownKind.place!(data, '/content/0')!;
    expect(data.text.slice(at.from, at.to)).toBe('# Moons');
    expect(markdownKind.itemAt!(data, data.text.indexOf('three'))).toBe('/content/0');
    expect(edit(data, parse({ content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }))).toBe('\ufeffx\r\n');
  });

  const host = (beside: Record<string, File> = {}): FormatHost & { warnings: string[] } => {
    const warnings: string[] = [];
    return { warnings, text: f => f.text(), beside: async a => beside[decodeURIComponent(a)], keep: async (_f, name) => `attachment:images/${name!.replace('.', '-0123456789ab.')}`, attachment: async () => new Blob(['x'], { type: 'image/png' }), warn: m => void warnings.push(m) };
  };
  const format = (id: string) => markdownFormats.find(f => f.id === id)!;
  it('comes from a file with the pictures beside it, and else as it is', async () => {
    const text = 'A   file\nas *it* is ![m](pics/my%20m.png) ![gone](gone.png)\n', o = host({ 'pics/my m.png': new File(['x'], 'my m.png', { type: 'image/png' }) });
    expect(await format('markdown.file').read!(new Blob([text]), o)).toEqual({ text: text.replace('pics/my%20m.png', 'images/my%20m-0123456789ab.png') });
    expect(o.warnings).toHaveLength(1);
    expect(await format('markdown.html').read!(new Blob(['<h1>A</h1><p>b <b>c</b></p>']), host())).toEqual({ text: '# A\n\nb **c**\n' });
  });
  it('goes to a file of its own, with its pictures inside', async () => {
    const write = async (id: string, text: string) => (await format(id).write!({ name: 'A', data: { text } as Json }, host())) as string;
    expect(await write('markdown.file', 'a   b\n')).toBe('a   b\n');
    expect(await write('markdown.file', '![m](m.png)\n')).toMatch(/^!\[m\]\[image1\]\n\n\[image1\]: <data:image\/png;base64,/);
    expect(await write('markdown.text', '# A\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')).toBe('A\n\na\tb\n1\t2\n');
    const page = await write('markdown.html', '| a | b |\n|---|--:|\n| 1 | <kbd>2</kbd> |\n\n![w](https://x.y/z.png)\n');
    expect(page).toContain('<th dir="auto">a</th>');
    expect(page).toContain('<td dir="auto" style="text-align: right;">2</td>');
    expect(page).not.toContain('x.y');
  });
});

describe('a table', () => {
  const at = (doc: PMNode, text: string) => textRuns(doc).find(r => r.text === text)!.start;
  const go = (text: string, cell: string, what: TableDo) => {
    const { doc } = pageOf(text), p = at(doc, cell);
    return rewrite(text, edited(doc, p, p, tableEdit(what)).doc);
  };
  const f = '| a | b |\n|---|---|\n| 1 | 2 |\n';
  it('gets rows and columns, and loses them', () => {
    expect(go(f, '1', 'rowAbove')).toBe('| a   | b   |\n| --- | --- |\n|     |     |\n| 1   | 2   |\n');
    expect(go(f, '2', 'columnAfter')).toBe('| a   | b   |     |\n| --- | --- | --- |\n| 1   | 2   |     |\n');
    expect(go(f, 'b', 'columnBefore')).toBe('| a   |     | b   |\n| --- | --- | --- |\n| 1   |     | 2   |\n');
    expect(go(f, 'a', 'deleteColumn')).toBe('| b   |\n| --- |\n| 2   |\n');
    expect(go(f, '1', 'deleteRow')).toBe('| a   | b   |\n| --- | --- |\n');
    expect(go(f, '1', 'right')).toBe('|   a | b   |\n| --: | --- |\n|   1 | 2   |\n');
    expect(go(f, '1', 'deleteTable')).toBe('');
    expect(go('x\n', 'x', 'insert')).toBe('x\n\n|     |     |     |\n| --- | --- | --- |\n|     |     |     |\n|     |     |     |\n');
    expect(() => go('x\n', 'x', 'deleteRow')).toThrow(/not in a table/);
    expect(() => go(f, '1', 'insert')).toThrow(/inside another/);
  });
});
