import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import file from '../../example-documents/project/Field guide.flow.json';
import type { Json } from '@chimerikal/plugin-api';
import { changedBlocks, count, describe as panels, edited, emptyFlow, hasMark, headings, markEdit, outline, parse, safeHref, styleAt, styleEdit, wrapEdit, wrapsAt, type Edit, type StyleName, type WrapName } from '../src/model';

const guide = file.data as unknown as Json;
const p = (text: string, ...marks: string[]): Json => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', ...(marks.length ? { marks: marks.map(type => ({ type })) } : {}), text }] } : {}) });
const flow = (...content: Json[]): Json => ({ content });
const back = (d: ReturnType<typeof parse>) => ({ content: d.toJSON().content });
const go = (data: Json, from: number, to: number, e: Edit) => back(edited(parse(data), from, to, e).doc);

describe('a Flow Document', () => {
  it('comes back the same from the editor, so opening one changes nothing', () => {
    for (const d of [guide, emptyFlow()]) expect(JSON.stringify(back(parse(d)))).toBe(JSON.stringify(d));
  });

  it('refuses what it does not know, and says what that is', () => {
    expect(() => parse({})).toThrow(/no list of blocks/);
    expect(() => parse(flow({ type: 'hologram' }))).toThrow(/hologram/);
    expect(() => parse(flow({ type: 'bullets', content: [p('x')] }))).toThrow();
    expect(() => parse(flow({ type: 'heading', attrs: { level: 'big' } }))).toThrow();
  });

  it('lists its headings as a tree, and describes one for Properties', () => {
    const d = guide;
    expect(outline(d).map(h => [h.id, h.name, h.children?.map(c => c.name)])).toEqual([
      ['/content/0', 'A field guide to small moons', ['What to look for', 'How to note one down', 'Working out the orbit', 'In other scripts']],
    ]);
    const jump = flow({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'c' }] }, { type: 'heading', attrs: { level: 1 } });
    expect(outline(jump).map(h => [h.name, h.children])).toEqual([['c', []], ['Heading', []]]);
    expect(panels(d, '/content/2')[0]!.fields[1]).toMatchObject({ path: '/content/2/attrs/level', type: 'number' });
    expect(panels(d, '/content/1')).toEqual([]);
    // Data this editor did not write must not break the Outliner or Properties.
    for (const bad of [null, 3, {}, { content: 'x' }, { content: [null, 1, { type: 'heading' }] }] as Json[]) expect(() => [outline(bad), panels(bad), headings(bad), count(bad)]).not.toThrow();
  });

  it('counts words, also where they have no spaces between them', () => {
    expect(count(flow(p('It’s a well-known 3.5 km moon.'), p('')))).toEqual({ words: 6, characters: 30 });
    expect(count(flow({ type: 'bullets', content: [{ type: 'item', content: [p('one')] }, { type: 'item', content: [p('two')] }] })).words).toBe(2);
    expect(count(flow(p('小さな月は丸くない'))).words).toBeGreaterThan(2);
  });
});

describe('what its Commands do', () => {
  it('formats and removes formats', () => {
    const d = flow(p('one two'));
    const bold = go(d, 1, 4, markEdit('bold', true));
    expect(bold.content[0].content).toEqual([{ type: 'text', marks: [{ type: 'bold' }], text: 'one' }, { type: 'text', text: ' two' }]);
    expect(hasMark(parse(bold), 1, 4, 'bold')).toBe(true);
    expect(hasMark(parse(bold), 1, 6, 'bold')).toBe(false);
    expect(hasMark(parse(flow(p(''))), 1, 1, 'bold')).toBe(false);
    expect(go(bold, 1, 8, markEdit('bold', false))).toEqual(d);
  });

  it('links only to safe places', () => {
    expect(['https://a.b', ' http://a.b ', 'mailto:a@b', 'tel:+1', 'other.flow.json', '/x', '#top'].map(safeHref)).toEqual(['https://a.b', 'http://a.b', 'mailto:a@b', 'tel:+1', 'other.flow.json', '/x', '#top']);
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:x', 'java\nscript:x', '\u0001javascript:x', ' data:text/html,x', 'vbscript:x', 'file:///c:/x', '', null, 3]) expect(safeHref(bad)).toBeUndefined();
    expect(() => go(flow(p('x')), 1, 2, markEdit('link', true, 'javascript:x'))).toThrow(/address/);
    // One that is already in a file is shown without its address.
    const bad = parse(flow({ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }], text: 'x' }] }));
    expect(JSON.stringify(bad.type.schema.marks.link!.spec.toDOM!(bad.firstChild!.firstChild!.marks[0]!, true))).not.toContain('javascript');
  });

  it('sets styles over several paragraphs, and a code block drops formats', () => {
    const d = flow(p('one', 'bold'), p('two'));
    const h = go(d, 2, 8, styleEdit('heading2'));
    expect(h.content.map((b: { type: string }) => b.type)).toEqual(['heading', 'heading']);
    expect(styleAt(parse(h), 2)).toBe('heading2');
    expect(go(d, 1, 1, styleEdit('codeblock')).content[0]).toEqual({ type: 'codeblock', content: [{ type: 'text', text: 'one' }] });
    expect(() => styleEdit('huge' as StyleName)).toThrow(/no style/);
  });

  it('puts paragraphs in lists and quotes, changes the kind of list, and takes them out', () => {
    const d = flow(p('one'), p('two'), p('three'));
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
    const heading = flow({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'one' }] });
    expect(go(heading, 1, 1, wrapEdit('bullets', true))).toEqual(flow({ type: 'bullets', content: [{ type: 'item', content: [p('one')] }] }));
    expect(() => wrapEdit('box' as WrapName, true)).toThrow(/no list/);
  });

  it('never makes a Document it cannot open again, whatever is selected', () => {
    const size = parse(guide).content.size;
    const one = fc.oneof(
      fc.record({ mark: fc.constantFrom('bold', 'code', 'strike' as const), on: fc.boolean() }).map(x => markEdit(x.mark as 'bold', x.on)),
      fc.constantFrom<StyleName[]>('paragraph', 'heading1', 'heading3', 'codeblock').map(styleEdit),
      fc.record({ w: fc.constantFrom<WrapName[]>('bullets', 'numbers', 'quote'), on: fc.boolean() }).map(x => wrapEdit(x.w, x.on)),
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
