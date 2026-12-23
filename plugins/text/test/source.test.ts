import fc from 'fast-check';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Json } from '@chimerikal/plugin-api';
import file from '../../example-documents/project/Field guide.richtext.json';
import { fromSource, headingsIn, toSource } from '../src/formats';
import { parse } from '../src/model';
import { addressAt, formatted, type Format } from '../src/source';

beforeAll(() => {
  const w = new JSDOM('').window;
  Object.assign(globalThis, { document: w.document, DOMParser: w.DOMParser });
});

type B = Record<string, Json>;
const p = (...content: (string | B)[]): B => ({ type: 'paragraph', ...(content.length ? { content: content.map(c => (typeof c === 'string' ? { type: 'text', text: c } : c)) } : {}) });
const pic = (width: number | null): B => ({ type: 'image', attrs: { src: 'attachment:images/a "b" (1)-3f2a9c1b0d4e.png', alt: 'The <moon> & "sun"', width } });
const doc = (...content: B[]) => parse({ content });

describe('a Rich Text edited as Markdown', () => {
  it('is the same Document while nothing is changed', () => {
    const d = parse(file.data as unknown as Json);
    expect(fromSource(toSource(d), d)).toBe(d);
    // Other signs for the same thing, and spaces, are no change either.
    expect(fromSource(toSource(d).replace(/^- /gm, '* '), d)).toBe(d);
  });

  it('changes only the block that was edited', () => {
    const d = doc(p(), p('one'), p(), p(), p('two'), p(), p('three'), p());
    const now = fromSource(toSource(d).replace('two', '**2**'), d);
    expect(now.childCount).toBe(8);
    for (const i of [0, 1, 2, 3, 5, 6, 7]) expect(now.child(i)).toBe(d.child(i));
    expect(now.child(4).toJSON()).toEqual({ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '2' }] });
  });

  it('leaves the other blocks alone, whatever is in them', () => {
    const text = fc.stringMatching(/^[ -~é月]{0,12}$/);
    const block = fc.oneof(
      fc.constant(p()), text.map(t => (t ? p(t) : p())), text.map((t): B => p(`x${t}`, { type: 'break' }, { type: 'text', text: `y${t}`, marks: [{ type: 'bold' }] })),
      text.map((t): B => ({ type: 'heading', attrs: { level: 2 }, ...(t ? { content: [{ type: 'text', text: t }] } : {}) })),
      text.map((t): B => ({ type: 'codeblock', ...(t ? { content: [{ type: 'text', text: t }] } : {}) })),
      text.map((t): B => ({ type: 'quote', content: [p(), p(`q${t}`), p()] })),
      text.map((t): B => ({ type: 'bullets', content: [{ type: 'item', content: [p(`i${t}`), p()] }] })),
    );
    fc.assert(fc.property(fc.array(block, { minLength: 1, maxLength: 6 }), content => {
      const d = doc(...content);
      expect(fromSource(toSource(d), d)).toBe(d);
      if (!d.textContent.trim()) return;
      // Something else first: the rest is there as it was, block for block.
      const now = fromSource(`Quite new\n\n${toSource(d)}`, d);
      expect(now.child(0).textContent).toBe('Quite new');
      expect(now.children.slice(1)).toEqual(d.children);
    }), { numRuns: 1500 });
  });

  it('puts in, takes out and empties', () => {
    const d = doc(p('one'), p(), p('two'));
    expect(fromSource('one\n\nnew\n\ntwo\n', d).textContent).toBe('onenewtwo');
    expect(fromSource('one\n\nnew\n\ntwo\n', d).childCount).toBe(4);
    expect(fromSource('two\n', d).textContent).toBe('two');
    expect(fromSource('', d).toJSON().content).toEqual([{ type: 'paragraph' }]);
    expect(fromSource('first', doc(p())).textContent).toBe('first');
  });

  it('keeps pictures, with their width', () => {
    for (const w of [null, 320]) {
      const d = doc(p('see ', pic(w)));
      expect(fromSource(toSource(d).replace('see', 'look at'), d).toJSON().content).toEqual([p('look at ', pic(w))]);
    }
  });

  it('never makes a picture of an address, or a link of code', () => {
    const d = fromSource('![x](https://example.com/a.png) [y](javascript:alert(1)) <img src=x onerror=alert(1)>', doc(p()));
    expect(JSON.stringify(d.toJSON())).not.toMatch(/image|javascript|onerror/);
  });

  it('finds the headings', () => {
    const t = '---\na: 1\n---\n# One\n\ntext\n\n```\n# not\n```\n\nTwo\n===\n\n> # inside\n';
    expect(headingsIn(t).map(i => t.slice(i, i + 3))).toEqual(['# O', 'Two']);
  });
});

describe('the buttons on Markdown', () => {
  /** `[` and `]` are the selection. */
  const run = (s: string, f: Format) => {
    const from = s.indexOf('['), to = s.indexOf(']') - 1;
    const r = formatted({ text: s.replace('[', '').replace(']', ''), from, to }, f);
    return `${r.text.slice(0, r.from)}[${r.text.slice(r.from, r.to)}]${r.text.slice(r.to)}`;
  };
  it('puts signs around words, and takes them off', () => {
    expect(run('a [bc] d', { mark: 'bold' })).toBe('a **[bc]** d');
    expect(run('a **[bc]** d', { mark: 'bold' })).toBe('a [bc] d');
    expect(run('a [**bc**] d', { mark: 'bold' })).toBe('a [bc] d');
    expect(run('a **[bc]** d', { mark: 'italic' })).toBe('a ***[bc]*** d');
    expect(run('a ***[bc]*** d', { mark: 'italic' })).toBe('a **[bc]** d');
    expect(run('a [***bc***] d', { mark: 'italic' })).toBe('a [**bc**] d');
    expect(run('a[ bc ]d', { mark: 'strike' })).toBe('a ~~[bc]~~ d');
    expect(run('a []', { mark: 'code' })).toBe('a `[]`');
    expect(run('[a]', { mark: 'underline' })).toBe('<u>[a]</u>');
  });
  it('makes headings, lists, quotes and code of lines', () => {
    expect(run('x\na[]b\ny', { style: 'heading2' })).toBe('x\n## ab[]\ny');
    expect(run('## a[]', { style: 'paragraph' })).toBe('a[]');
    expect(run('[a\n\nb]', { wrap: 'bullets' })).toBe('[- a\n\n- b]');
    expect(run('[- a\n- b]', { wrap: 'numbers' })).toBe('[1. a\n2. b]');
    expect(run('[1. a\n2. b]', { wrap: 'numbers' })).toBe('[a\nb]');
    expect(run('[a\n\nb]', { wrap: 'quote' })).toBe('[> a\n>\n> b]');
    expect(run('[a]', { style: 'codeblock' })).toBe('```\na\n```[]');
  });
  it('makes a link, and selects what is left to type', () => {
    expect(formatted({ text: 'see it', from: 4, to: 6 }, { mark: 'link' })).toEqual({ text: 'see [it](https://)', from: 9, to: 17 });
  });
});

describe('the address at a place in the text', () => {
  /** The place is where the | is. */
  const at = (s: string, markdown = false) => addressAt(s.replace('|', ''), s.indexOf('|'), markdown);

  it('is one that is written out, without what comes after it', () => {
    expect(at('See https://exa|mple.com/a_(b)?c=1#d, or not.')).toBe('https://example.com/a_(b)?c=1#d');
    expect(at('(at https://example.com/|a).')).toBe('https://example.com/a');
    expect(at('one\n|mailto:a@example.com\nthree')).toBe('mailto:a@example.com');
    expect(at('url = "https://example.com|"')).toBe('https://example.com');
  });
  it('is none beside it, on another line, or of another kind', () => {
    for (const s of ['Se|e https://example.com', 'https://example.com and| more', 'https://example.com\n|', 'file:///C:/|x', 'java|script:x', 'list[i](val|ue)', '|']) expect(at(s), s).toBeUndefined();
  });
  it('is in Markdown also the one behind the words of a link', () => {
    expect(at('A [good |guide](https://example.com/a\\(b\\)) here', true)).toBe('https://example.com/a(b)');
    expect(at('A [plan](<my pla|n.txt>)', true)).toBe('my plan.txt');
    expect(at('[a](one) and [b](t|wo)', true)).toBe('two');
    expect(at('Go to [part](#the-pa|rt)', true)).toBe('#the-part');
  });
});
