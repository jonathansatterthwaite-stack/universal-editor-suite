import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import file from './fixtures/Field guide.richtext.json';
import type { Json } from '@chimerikal/plugin-api';
import { findMatches } from '../../../packages/core/src/find';
import { changedBlocks, count, describe as panels, edited, emptyRich, hasMark, headings, imageEdit, images, markEdit, numberedAt, outline, parse, pointerAt, positionOf, safeHref, settle, textEdit, textRuns, styleAt, styleEdit, wrapEdit, wrapsAt, type Edit, type StyleName, type WrapName } from '../src/model';

const guide = file.data as unknown as Json;
const p = (text: string, ...marks: string[]): Json => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', ...(marks.length ? { marks: marks.map(type => ({ type })) } : {}), text }] } : {}) });
const rich = (...content: Json[]): Json => ({ content });
const back = (d: ReturnType<typeof parse>) => ({ content: d.toJSON().content });
const go = (data: Json, from: number, to: number, e: Edit) => back(edited(parse(data), from, to, e).doc);

describe('a Rich Text Document', () => {
  it('comes back the same from the editor, so opening one changes nothing', () => {
    for (const d of [guide, emptyRich()]) expect(JSON.stringify(back(parse(d)))).toBe(JSON.stringify(d));
  });

  it('has what a file left out, and is otherwise left alone', () => {
    const bare = rich({ type: 'heading', content: [{ type: 'text', text: 'H' }] }, { type: 'quote', content: [{ type: 'numbers', attrs: null, content: [{ type: 'item', content: [p('x')] }] }] }, p('y'));
    const all = settle(bare, {}) as { content: Json[] };
    expect(all).toEqual(back(parse(bare)));
    expect(panels(all, '/content/1/content/0')).toMatchObject([{ fields: [{ path: '/content/1/content/0/attrs/start' }, {}] }]);
    expect(all.content[2]).toBe((bare as { content: Json[] }).content[2]);
    // Nothing to add: the same object, so that no change is seen. Blocks from before are not looked at again.
    for (const d of [guide, all, emptyRich()]) expect(settle(d, {})).toBe(d);
    expect(settle(bare, { was: bare })).toBe(bare);
    // What is wrong stays so, for the message about it.
    for (const bad of [null, 3, [], {}, { content: 'x' }, { content: [null, 1, { type: 'hologram' }, { type: 'heading', attrs: [1] }, { type: 'heading', attrs: { level: 'big' } }] }] as Json[]) expect(settle(bad, {})).toBe(bad);
    expect(settle(rich({ type: 'image', attrs: { src: 'a', extra: 1 } }), {})).toEqual(rich({ type: 'image', attrs: { src: 'a', extra: 1, alt: '', width: null } }));
  });

  it('refuses what it does not know, and says what that is', () => {
    expect(() => parse({})).toThrow(/no list of blocks/);
    expect(() => parse(rich({ type: 'hologram' }))).toThrow(/hologram/);
    expect(() => parse(rich({ type: 'bullets', content: [p('x')] }))).toThrow();
    expect(() => parse(rich({ type: 'heading', attrs: { level: 'big' } }))).toThrow();
  });

  it('lists its headings as a tree, and describes one for Properties', () => {
    const d = guide;
    expect(outline(d).map(h => [h.id, h.name, h.children?.map(c => c.name)])).toEqual([
      ['/content/0', 'A field guide to small moons', ['Four moons: the smaller they are, the less round', 'What to look for', 'How to note one down', 'Working out the orbit', 'In other scripts']],
    ]);
    const jump = rich({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'c' }] }, { type: 'heading', attrs: { level: 1 } });
    expect(outline(jump).map(h => [h.name, h.children])).toEqual([['c', []], ['Heading', []]]);
    expect(panels(d, '/content/3')[0]!.fields[1]).toMatchObject({ path: '/content/3/attrs/level', type: 'number' });
    expect(panels(d, '/content/1')).toEqual([]);
    // Data this editor did not write must not break the Outliner or Properties.
    for (const bad of [null, 3, {}, { content: 'x' }, { content: [null, 1, { type: 'heading' }] }] as Json[]) expect(() => [outline(bad), panels(bad), headings(bad), count(bad), images(bad)]).not.toThrow();
  });

  it('counts words, also where they have no spaces between them', () => {
    expect(count(rich(p('It’s a well-known 3.5 km moon.'), p('')))).toEqual({ words: 6, characters: 30 });
    expect(count(rich({ type: 'bullets', content: [{ type: 'item', content: [p('one')] }, { type: 'item', content: [p('two')] }] })).words).toBe(2);
    expect(count(rich(p('小さな月は丸くない'))).words).toBeGreaterThan(2);
  });
});

const pic = (src: string, alt = '', width: number | null = null): Json => ({ type: 'image', attrs: { src, alt, width } });
describe('pictures', () => {
  const moon = 'attachment:images/My moon-0123456789ab.png';
  it('go in the text, in place of the selection, or after a code block', () => {
    const one = go(rich(p('ab')), 2, 2, imageEdit([{ src: moon, width: 300.4 }, { src: moon }]));
    expect(one).toEqual(rich({ type: 'paragraph', content: [{ type: 'text', text: 'a' }, pic(moon, '', 300), pic(moon), { type: 'text', text: 'b' }] }));
    expect(go(rich(p('one'), p('two')), 2, 8, imageEdit([{ src: moon }])).content).toHaveLength(1);
    const code = { type: 'codeblock', attrs: { language: '' }, content: [{ type: 'text', text: 'x = 1' }] };
    expect(go(rich(code), 3, 3, imageEdit([{ src: moon }]))).toEqual(rich(code, { type: 'paragraph', content: [pic(moon)] }));
    // Lists selected with nothing after them but a rule: what is selected then is the rule, not a place in text.
    const inner = { type: 'bullets', content: [{ type: 'item', content: [p('b')] }] }, rule = { type: 'rule' };
    const nested = rich(p('a'), { type: 'bullets', content: [{ type: 'item', content: [p('a'), inner] }] }, rule);
    for (let from = 3; from < 12; from++) for (let to = from; to <= 18; to++) expect(JSON.stringify(go(nested, from, to, imageEdit([{ src: moon }])))).toContain(JSON.stringify(pic(moon)));
    expect(go(rich(p('x')), 1, 1, imageEdit([]))).toEqual(rich(p('x')));
    expect(() => imageEdit([{ src: 'https://x.y/a.png' }])).toThrow(/attachment/);
  });
  it('are Items: in their section, with a name, a description and a width', () => {
    const d = rich({ type: 'paragraph', content: [pic(moon)] }, { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H' }] }, { type: 'bullets', content: [{ type: 'item', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }, pic(moon, 'A moon')] }] }] });
    const at = '/content/2/content/0/content/0/content/1';
    expect(outline(d)).toEqual([{ id: '/content/0/content/0', name: 'My moon.png', type: 'image' }, { id: '/content/1', name: 'H', type: 'heading 1', children: [{ id: at, name: 'A moon', type: 'image' }] }]);
    expect(panels(d, at)[0]!.fields.map(f => f.path ?? f.value)).toEqual([`${at}/attrs/alt`, `${at}/attrs/width`, `${at}/attrs/src`]);
  });
  it('have a place in the text for each pointer, and back', () => {
    const doc = parse(guide);
    let seen = 0;
    doc.descendants((_n, pos) => void (seen++, expect(positionOf(doc, pointerAt(doc, pos))).toBe(pos)));
    expect(seen).toBeGreaterThan(40);
    for (const bad of ['', '/content', '/content/99', '/content/1/content/99', '/content/x', '/vars/1']) expect(positionOf(doc, bad)).toBeUndefined();
  });
});

describe('a numbered list', () => {
  const li = (...content: Json[]): Json => ({ type: 'item', content }), ol = (start: number, ...content: Json[]): Json => ({ type: 'numbers', attrs: { start }, content });
  const d = rich(ol(1, li(p('first'))), { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H' }] }, ol(5, li(p('a')), li(p('b'), { type: 'bullets', content: [li(p('c'), ol(2, li(p('d'))))] })), p('end'));
  it('is an Item while the caret is in it, with the number it starts at', () => {
    const doc = parse(d), at = (text: string) => numberedAt(doc, textRuns(doc).find(r => r.text === text)!.start);
    expect(['first', 'H', 'a', 'b', 'c', 'd', 'end'].map(at)).toEqual(['/content/0', undefined, '/content/2', '/content/2', undefined, '/content/2/content/1/content/1/content/0/content/1', undefined]);
    expect(panels(d, '/content/2')).toMatchObject([{ title: 'Numbering', fields: [{ path: '/content/2/attrs/start', type: 'number', whole: true }, { label: 'Items', value: 2 }] }]);
  });
  it('has no row in the Outliner: its section stands for it', () => {
    expect(outline(d)).toEqual([{ id: '/content/1', name: 'H', type: 'heading 1', children: [], holds: ['/content/2', '/content/2/content/1/content/1/content/0/content/1'] }]);
  });
});

describe('Find and Replace', () => {
  /** What the Find bar hands the editor, and the editor `rich.replace`. */
  const ranges = (d: Json, text: string) => {
    const runs = textRuns(parse(d));
    return findMatches(runs.map(r => r.text), { text, matchCase: true }).map(m => [runs[m.text]!.start + m.from, runs[m.text]!.start + m.to] as [number, number]);
  };
  const t = (text: string, ...marks: string[]): Json => ({ type: 'text', ...(marks.length ? { marks: marks.map(type => ({ type })) } : {}), text });
  const para = (...content: Json[]): Json => ({ type: 'paragraph', ...(content.length ? { content } : {}) });

  it('keeps the formats of what it replaces', () => {
    const d = rich(para(t('a '), t('moon', 'bold'), t(' and mo'), t('on', 'italic')));
    expect(go(d, 0, 0, textEdit(ranges(d, 'moon'), 'star'))).toEqual(rich(para(t('a '), t('star', 'bold'), t(' and star'))));
  });
  it('sees a picture and a line break as one character each, and neither is taken out', () => {
    const image: Json = { type: 'image', attrs: { src: 'attachment:images/x.png', alt: '', width: null } };
    const d = rich(para(t('ab'), image, t('ab'), { type: 'break' }, t('ab')));
    expect(textRuns(parse(d))).toEqual([{ text: 'ab\ufffcab\nab', start: 1 }]);
    expect(go(d, 0, 0, textEdit(ranges(d, 'ab'), 'x'))).toEqual(rich(para(t('x'), image, t('x'), { type: 'break' }, t('x'))));
  });
  it('a paragraph that loses all its text stays, in lists and tables of code too', () => {
    const d = rich(para(t('gone')), { type: 'bullets', content: [{ type: 'item', content: [para(t('gone'))] }] }, { type: 'codeblock', attrs: { language: '' }, content: [t('gone\ngone')] });
    expect(go(d, 0, 0, textEdit(ranges(d, 'gone'), ''))).toEqual(rich(para(), { type: 'bullets', content: [{ type: 'item', content: [para()] }] }, { type: 'codeblock', attrs: { language: '' }, content: [t('\n')] }));
  });
  it('refuses places that are not in one piece of text', () => {
    const d = rich(para(t('one')), para(t('two')));
    for (const bad of [[2, 8], [3, 2], [0, 1]] as [number, number][]) expect(() => go(d, 0, 0, textEdit([bad], 'x'))).toThrow(/no text/);
    expect(() => go(d, 0, 0, textEdit([[2, 99]], 'x'))).toThrow();
  });
  it('does what replacing in each text would do, whatever the text', () => {
    const word = fc.string({ unit: fc.constantFrom('a', 'b', ' '), minLength: 1, maxLength: 6 });
    const piece = fc.record({ w: word, m: fc.constantFrom([], ['bold'], ['italic', 'bold']) }).map(x => t(x.w, ...x.m));
    const block = fc.oneof(fc.array(piece, { maxLength: 4 }).map(x => para(...x)), fc.array(piece, { maxLength: 3 }).map(x => ({ type: 'quote', content: [para(...x)] }) as Json));
    fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 5 }), fc.string({ unit: fc.constantFrom('a', 'b'), minLength: 1, maxLength: 2 }), fc.constantFrom('', 'a', 'abab', 'xyz'), (blocks, text, by) => {
        const d = rich(...blocks), before = textRuns(parse(d)).map(r => r.text);
        const after = go(d, 0, 0, textEdit(ranges(d, text), by));
        expect(textRuns(parse(after)).map(r => r.text)).toEqual(before.map(x => x.replaceAll(text, by)));
      }),
      { numRuns: 300 },
    );
  });
});

describe('what its Commands do', () => {
  it('formats and removes formats', () => {
    const d = rich(p('one two'));
    const bold = go(d, 1, 4, markEdit('bold', true));
    expect(bold.content[0].content).toEqual([{ type: 'text', marks: [{ type: 'bold' }], text: 'one' }, { type: 'text', text: ' two' }]);
    expect(hasMark(parse(bold), 1, 4, 'bold')).toBe(true);
    expect(hasMark(parse(bold), 1, 6, 'bold')).toBe(false);
    expect(hasMark(parse(rich(p(''))), 1, 1, 'bold')).toBe(false);
    expect(go(bold, 1, 8, markEdit('bold', false))).toEqual(d);
  });

  it('links only to safe places', () => {
    expect(['https://a.b', ' http://a.b ', 'mailto:a@b', 'tel:+1', 'other.rich.json', '/x', '#top'].map(safeHref)).toEqual(['https://a.b', 'http://a.b', 'mailto:a@b', 'tel:+1', 'other.rich.json', '/x', '#top']);
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:x', 'java\nscript:x', '\u0001javascript:x', ' data:text/html,x', 'vbscript:x', 'file:///c:/x', '', null, 3]) expect(safeHref(bad)).toBeUndefined();
    expect(() => go(rich(p('x')), 1, 2, markEdit('link', true, 'javascript:x'))).toThrow(/address/);
    // One that is already in a file is shown without its address.
    const bad = parse(rich({ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }], text: 'x' }] }));
    expect(JSON.stringify(bad.type.schema.marks.link!.spec.toDOM!(bad.firstChild!.firstChild!.marks[0]!, true))).not.toContain('javascript');
  });

  it('sets styles over several paragraphs, and a code block drops formats', () => {
    const d = rich(p('one', 'bold'), p('two'));
    const h = go(d, 2, 8, styleEdit('heading2'));
    expect(h.content.map((b: { type: string }) => b.type)).toEqual(['heading', 'heading']);
    expect(styleAt(parse(h), 2)).toBe('heading2');
    expect(go(d, 1, 1, styleEdit('codeblock')).content[0]).toEqual({ type: 'codeblock', attrs: { language: '' }, content: [{ type: 'text', text: 'one' }] });
    expect(() => styleEdit('huge' as StyleName)).toThrow(/no style/);
  });

  it('puts paragraphs in lists and quotes, changes the kind of list, and takes them out', () => {
    const d = rich(p('one'), p('two'), p('three'));
    const list = go(d, 1, 8, wrapEdit('bullets', true));
    expect(list.content.map((b: { type: string }) => b.type)).toEqual(['bullets', 'paragraph']);
    expect(list.content[0].content).toHaveLength(2);
    const numbers = go(list, 3, 3, wrapEdit('numbers', true));
    expect(numbers.content[0].type).toBe('numbers');
    const all = parse(numbers).content.size;
    expect(go(numbers, 3, all, wrapEdit('numbers', false))).toEqual(d);
    const quote = go(d, 1, all, wrapEdit('quote', true));
    expect([...wrapsAt(parse(quote), 3)]).toEqual(['quote']);
    expect(go(quote, 3, 3, wrapEdit('quote', false)).content[0]).toEqual(p('one'));
    const heading = rich({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'one' }] });
    expect(go(heading, 1, 1, wrapEdit('bullets', true))).toEqual(rich({ type: 'bullets', content: [{ type: 'item', content: [p('one')] }] }));
    expect(() => wrapEdit('box' as WrapName, true)).toThrow(/no list/);
  });

  it('never makes a Document it cannot open again, whatever is selected', () => {
    const size = parse(guide).content.size;
    const one = fc.oneof(
      fc.record({ mark: fc.constantFrom('bold', 'code', 'strike' as const), on: fc.boolean() }).map(x => markEdit(x.mark as 'bold', x.on)),
      fc.constantFrom<StyleName[]>('paragraph', 'heading1', 'heading3', 'codeblock').map(styleEdit),
      fc.record({ w: fc.constantFrom<WrapName[]>('bullets', 'numbers', 'quote'), on: fc.boolean() }).map(x => wrapEdit(x.w, x.on)),
      fc.nat(2).map(n => imageEdit(Array.from({ length: n }, () => ({ src: 'attachment:images/x.png' })))),
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: -5, max: size + 5 }), fc.integer({ min: -5, max: size + 5 }), one), { maxLength: 12 }), edits => {
        let doc = parse(guide);
        for (const [a, b, e] of edits) {
          const r = edited(doc, Math.min(a, b), Math.max(a, b), e);
          // The steps an open editor takes lead to the same place as the Document.
          expect(r.steps.reduce((d, s) => s.apply(d).doc!, doc).eq(r.doc)).toBe(true);
          // And the blocks that differ are all it takes to bring another copy there.
          const diff = changedBlocks(doc, r.doc);
          if (diff) {
            const blocks = [...doc.toJSON().content];
            blocks.splice(diff.at, diff.remove, ...diff.insert);
            expect(parse({ content: blocks }).eq(r.doc)).toBe(true);
          } else expect(r.doc.eq(doc)).toBe(true);
          doc = parse(back(r.doc));
        }
      }),
      { numRuns: 1500 },
    );
  });
});
