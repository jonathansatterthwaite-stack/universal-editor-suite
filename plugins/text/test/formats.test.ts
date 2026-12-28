import fc from 'fast-check';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FormatHost, Json } from '@chimerikal/plugin-api';
import file from './fixtures/Field guide.richtext.json';
import { decodeText } from '../../../packages/shell/src/filedialogs';
import { fromHtml, pictureIn, plainText, readHtml, readMarkdown, richOf, writeHtml, writeMarkdown, writeText } from '../src/formats';
import { parse, safeHref } from '../src/model';

beforeAll(() => {
  const w = new JSDOM('').window;
  Object.assign(globalThis, { document: w.document, DOMParser: w.DOMParser });
});

type B = Record<string, Json>;
const t = (text: string, ...marks: (string | B)[]): B => ({ type: 'text', ...(marks.length ? { marks: marks.map(m => (typeof m === 'string' ? { type: m } : m)) } : {}), text });
const p = (...content: (string | B)[]): B => ({ type: 'paragraph', ...(content.length ? { content: content.map(c => (typeof c === 'string' ? t(c) : c)) } : {}) });
const h = (level: number, text: string): B => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const item = (...content: B[]): B => ({ type: 'item', content });
const bullets = (...content: B[]): B => ({ type: 'bullets', content });
const numbers = (start: number, ...content: B[]): B => ({ type: 'numbers', attrs: { start }, content });
const pre = (text: string, language = ''): B => ({ type: 'codeblock', attrs: { language }, content: [t(text)] });
/** Cells with one text each, or none; `aligns` of the columns. */
const table = (rows: (string | B)[][], aligns: (string | null)[] = []): B => ({ type: 'table', content: rows.map(r => ({ type: 'row', content: r.map((c, i) => ({ type: 'cell', attrs: { align: aligns[i] ?? null }, ...(c === '' ? {} : { content: [typeof c === 'string' ? t(c) : c] }) })) })) });
const link = (href: string): B => ({ type: 'link', attrs: { href } });
const br: B = { type: 'break' };
const pic = (src: string, alt = '', width: number | null = null): B => ({ type: 'image', attrs: { src, alt, width } });

const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
function host(files: Record<string, Blob> = {}, beside: Record<string, File> = {}) {
  const warnings: string[] = [];
  const names: (string | undefined)[] = [];
  const h: FormatHost = {
    text: decodeText,
    keep: async (f, name) => {
      names.push(name);
      const ref = `attachment:images/${Object.keys(files).length + 1}.${f.type.split('/')[1]!.split('+')[0]}`;
      files[ref] = f;
      return ref;
    },
    beside: async address => beside[address],
    attachment: async ref => files[ref],
    warn: m => void warnings.push(m),
  };
  return { h, files, warnings, names };
}
const md = async (text: string, o = host()) => ((await readMarkdown(new Blob([text]), o.h)) as { content: B[] }).content;
const html = async (text: string, o = host()) => ((await readHtml(new Blob([text]), o.h)) as { content: B[] }).content;
const toMd = (content: B[], o = host()) => writeMarkdown({ data: { content } }, o.h);

describe('Markdown', () => {
  it('reads what people write', async () => {
    expect(await md('# Title\n\nSome *soft* and **loud**, ~~gone~~, `x < y`, <u>under</u>\nsame line.  \nNext [site](https://a.b "t").\n\n> quoted\n\n3. three\n4. four\n   - in\n\n```js\nlet a;\n```\n\n***')).toEqual([
      h(1, 'Title'),
      p('Some ', t('soft', 'italic'), ' and ', t('loud', 'bold'), ', ', t('gone', 'strike'), ', ', t('x < y', 'code'), ', ', t('under', 'underline'), ' same line.', br, 'Next ', t('site', link('https://a.b')), '.'),
      { type: 'quote', content: [p('quoted')] },
      numbers(3, item(p('three')), item(p('four'), bullets(item(p('in'))))),
      pre('let a;', 'js'),
      { type: 'rule' },
    ]);
    expect(await md('')).toEqual([p()]);
  });

  it('has tables, and the settings some apps put at the start', async () => {
    const o = host();
    expect(await md('---\ntitle: Moons\ntags:\n  - space\n---\n\n| Name | km |\n|---|---|\n| Deimos | 12 |\n', o)).toEqual([pre('title: Moons\ntags:\n  - space', '---'), table([['Name', 'km'], ['Deimos', '12']])]);
    expect(o.warnings).toEqual([]);
    const blocks = [pre('title: Moons', '---'), table([['a|b', 'km', ''], [t('x', 'bold'), '12', '']], ['center', 'right'])];
    const text = await writeMarkdown({ data: { content: blocks } }, host().h);
    expect(text).toBe('---\ntitle: Moons\n---\n\n| a\\|b  |  km |     |\n| :---: | --: | --- |\n| **x** |  12 |     |\n');
    expect(await md(text)).toEqual(blocks);
    // A line across the page first is not settings.
    expect(await md('---\n\nHello\n\n---\n')).toEqual([{ type: 'rule' }, p('Hello'), { type: 'rule' }]);
  });

  it('writes it back so that it reads well', async () => {
    const o = host({ 'attachment:images/a.png': new Blob([Uint8Array.from(atob(DOT), c => c.charCodeAt(0))], { type: 'image/png' }) });
    const text = await toMd([h(2, 'Moons'), p('Not ', t('round ', 'italic'), 'at 5 * 3 <b>, snake_case, https://a.b/c_d_e.'), bullets(item(p('one')), item(p('two'), numbers(9, item(p('x')), item(p('y'))))), p(pic('attachment:images/a.png', 'A dot'), ' and again ', pic('attachment:images/a.png'))], o);
    expect(text).toBe(`## Moons\n\nNot *round* at 5 \\* 3 \\<b>, snake_case, https://a.b/c_d_e.\n\n- one\n- two\n\n  9.  x\n  10. y\n\n![A dot][image1] and again ![][image1]\n\n[image1]: <data:image/png;base64,${DOT}>\n`);
  });

  it('brings the example back as it was, with its pictures', async () => {
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' });
    const data = file.data as unknown as Json;
    const srcs = [...JSON.stringify(data).matchAll(/attachment:[^"]+/g)].map(m => m[0]);
    for (const [write, read, width] of [[writeMarkdown, readMarkdown, false], [writeHtml, readHtml, true]] as const) {
      const o = host(Object.fromEntries(srcs.map(s => [s, svg])));
      const back = JSON.stringify(await read(new Blob([await write({ name: 'x', data }, o.h)]), o.h)).replace(/attachment:[^"]+/g, 'P');
      const want = JSON.stringify(data).replace(/attachment:[^"]+/g, 'P');
      expect(back).toBe(width ? want : want.replace(/"width":\d+/g, '"width":null'));
      expect(o.warnings).toEqual([]);
    }
  });

  it('keeps empty lists in empty lists, which three deep would be a line across the page', async () => {
    const e = item(p());
    for (const c of [bullets(item(p(), bullets(item(p(), bullets(e))))), bullets(item(p(), bullets(item(p(), bullets(e, e)), item(p('c'))))), bullets(item(p('x'), bullets(item(p(), bullets(item(p(), bullets(e))))))), bullets(item(p(), bullets(e), bullets(item(p('a')))))])
      expect(await md(await toMd([c]))).toEqual([c]);
  });

  it('comes back the same, whatever is in it', async () => {
    // Spaces at the ends of a line, and empty paragraphs, mean nothing in Markdown.
    const word = fc.stringMatching(/^[a-z0-9*_`~<>&#+\-.|!()[\]\\=:é月"']{1,8}$/).filter(w => !/:\/\/|^&|@|^\[[ x]\]/.test(w));
    const words = fc.array(word, { minLength: 1, maxLength: 4 }).map(w => w.join(' '));
    const plain = words.map(w => p(w));
    const marked = fc.tuple(words, fc.subarray(['bold', 'italic', 'underline', 'strike'], { minLength: 1 }), words).map(([a, m, b]) => p(`${a.replace(/[^a-z0-9é月 ]/g, 'a')} `, t(`m${b.replace(/[^a-z0-9é月 ]/g, 'a')}m`, ...m), ' end'));
    const broken = fc.tuple(words, words).map(([a, b]) => p(a, br, b));
    const codes = fc.tuple(words, fc.stringMatching(/^[a-z`*<&_\\]{1,6}$/)).map(([a, c]) => p(`${a} `, t(c, 'code'), ' end'));
    const block = fc.letrec<{ block: B; list: B }>(tie => ({
      block: fc.oneof(
        { depthSize: 'small', withCrossShrink: true }, plain, marked, broken, codes, words.map(w => h(3, w)),
        fc.array(fc.stringMatching(/^[a-z`~ #>-]{0,8}$/), { minLength: 1, maxLength: 4 }).filter(l => l.join('') !== '' && l.at(-1) !== '').map(l => pre(l.join('\n'))),
        fc.constant<B>({ type: 'rule' }), tie('list'), fc.array(tie('block'), { minLength: 1, maxLength: 3 }).map((content): B => ({ type: 'quote', content })),
      ),
      list: fc.tuple(fc.boolean(), fc.integer({ min: 1, max: 99 }), fc.array(fc.tuple(fc.oneof({ weight: 4, arbitrary: plain }, { weight: 1, arbitrary: fc.constant(p()) }), fc.array(tie('block'), { maxLength: 2 })).filter(([a, b]) => !!a.content || b[0]?.type !== 'paragraph').map(([a, b]) => item(a, ...b)), { minLength: 1, maxLength: 3 }))
        .map(([n, start, items]) => (n ? numbers(start, ...items) : bullets(...items))),
    })).block;
    await fc.assert(fc.asyncProperty(fc.array(block, { minLength: 1, maxLength: 4 }), async content => {
      const text = await toMd(content);
      expect(await md(text), text).toEqual(content);
    }), { numRuns: 1500 });
  });
});

describe('HTML', () => {
  it('writes one page that needs no other file', async () => {
    const o = host({ 'attachment:a.png': new Blob(['x'], { type: 'image/png' }) });
    const page = await writeHtml({ name: 'A <b> & c', data: { content: [p('Hi ', t('you', 'bold')), p(pic('attachment:a.png', 'dot', 40), pic('attachment:gone.png', 'lost'))] } }, o.h);
    expect(page).toContain('<title>A &lt;b&gt; &amp; c</title>');
    expect(page).toContain('<p dir="auto">Hi <strong>you</strong></p>\n<p dir="auto"><img alt="dot" width="40" src="data:image/png;base64,eA==">lost</p>');
    expect(page).not.toContain('attachment');
    expect(await writeHtml({ name: 'x', data: { content: [p('小さな月'), p('달'), p('月')] } }, o.h)).toContain('<p dir="auto" lang="ja">小さな月</p>\n<p dir="auto" lang="ko">달</p>\n<p dir="auto">月</p>');
    expect(o.warnings).toEqual(['1 image was not found, so only the description is there.']);
  });

  it('says so when its pictures are too much for one file', async () => {
    const data = { content: [p(pic('attachment:a.png')), p(pic('attachment:a.png'))] };
    const o = host({ 'attachment:a.png': { size: 200e6, type: 'image/png', arrayBuffer: async () => new ArrayBuffer(1) } as Blob });
    await expect(writeHtml({ name: 'x', data }, o.h)).rejects.toThrow(/images are too large/);
    expect(await writeMarkdown({ data }, o.h)).toContain('[image1]: <data:');
  });

  it('takes the pictures inside a page, and leaves the others where they are', async () => {
    const o = host();
    expect(await html(`<p><img src="data:image/png;base64,${DOT}" alt="A dot" width="30"><img src="https://x.y/track.gif?me"><img src="pics/b.png" alt="B"><a href="https://z.z"><img src="https://x.y/badge.svg" alt="build"></a><img src="javascript:alert(1)"></p><p><img data-attachment="attachment:../../private.png" src="x.png"></p>`, o)).toEqual([
      p(pic('attachment:images/1.png', 'A dot', 30), t('track.gif', link('https://x.y/track.gif?me')), t('B', link('pics/b.png')), t('build', link('https://z.z')), 'javascript:alert(1)'),
      p(t('x.png', link('x.png'))),
    ]);
    expect(o.files['attachment:images/1.png']?.type).toBe('image/png');
    expect(o.names).toEqual(['A dot.']);
    expect(o.warnings).toEqual(['5 images are not inside the file, so links stand in their place.', 'Images beside a file come along when they are dropped with it, or in the same folder.']);
  });

  it('takes the pictures that came with the file, and nothing else', async () => {
    const o = host({}, { 'pics/b%20c.png': new File(['x'], 'b c.png', { type: 'image/png' }), 'run.html': new File(['x'], 'run.html', { type: 'text/html' }) });
    expect(await md('![B](<pics/b c.png>) ![R](run.html) ![F](https://x.y/f.png)', o)).toEqual([p(pic('attachment:images/1.png', 'B'), ' ', t('R', link('run.html')), ' ', t('F', link('https://x.y/f.png')))]);
    expect(o.names).toEqual(['b c.png']);
    expect(o.warnings[0]).toBe('2 images are not inside the file, so links stand in their place.');
    // One that is only on the web cannot be dropped with it.
    const far = host();
    await md('![F](https://x.y/f.png)', far);
    expect(far.warnings).toHaveLength(1);
  });

  it('reads a table that lays out a page as the page, and one of data as text', async () => {
    expect(await html('<table><tr><td><h1>Hello</h1><ul><li>a</li></ul></td><td>side</td></tr><tr><td>x</td><td>y</td></tr></table>')).toEqual([h(1, 'Hello'), bullets(item(p('a'))), p('side'), p('x'), p('y')]);
    expect(await html('<table><caption>Sizes</caption><tr><th>a<th>b|c<tr><td>1<td></table>')).toEqual([p('Sizes'), table([['a', 'b|c'], ['1', '']])]);
    // One cell over several is in the first of them.
    const [spans] = (await html('<table><tr><td colspan=2>a<td align=right>b<tr><td rowspan=2><p>c</p><p>d</p><td>e<td>f<tr><td>g<td>h</table>')) as { content: { content: { content?: B[]; attrs: B }[] }[] }[];
    expect(spans!.content.map(r => r.content.map(c => (c.content ?? []).map(x => x.text ?? '/').join('')))).toEqual([['a', '', 'b'], ['c/d', 'e', 'f'], ['', 'g', 'h']]);
    expect(spans!.content[0]!.content[2]!.attrs).toEqual({ align: 'right' });
  });

  it('keeps a list item that starts with something other than text in its place', async () => {
    expect(await html('<ul><li>a<ul><li><div> <h2>b</h2></div></li><li><ul><li>c</li></ul></li></ul></li></ul>')).toEqual([bullets(item(p('a'), bullets(item(p(), h(2, 'b')), item(p(), bullets(item(p('c')))))))]);
  });

  it('knows a picture by its type, and refuses anything else', () => {
    expect(pictureIn('data:image/svg+xml;utf8,%3Csvg/%3E')?.size).toBe(6);
    for (const bad of ['data:text/html,<b>', 'data:image/png;base64,***', 'data:image/png,%zz', 'https://a.b/c.png', 'data:image/png;base64', '']) expect(pictureIn(bad), bad).toBeUndefined();
  });

  it('makes a sound Document of anything, with no address that could run', async () => {
    const bit = fc.oneof(
      fc.constantFrom('<p>', '</p>', '<ul>', '<li>', '</ul>', '<ol start="x">', '<ol start=-4>', '<table>', '<tr>', '<td>', '</table>', '<pre>', '</pre>', '<blockquote>', '<h1>', '</h1>', '<br>', '<b>', '</i>', '<script>alert(1)</script>', '<style>p{}</style>', '<svg><script>x</script></svg>', '<template><p>x</template>', '<math><mi>x', '<!--', '-->', '<![CDATA[', '&#0;', '&amp', '<select><option>x', '<frameset>', '</body>', '<base href="javascript:">',
        '<a href="javascript:alert(1)">x</a>', '<a href=" java\nscript:alert(1)">x</a>', '<img src=x onerror=alert(1)>', '<img src="data:text/html,x">', '<img width=1e99 src="data:image/png;base64,AAAA">', '![a](javascript:x)', '[a](data:text/html,x)', '<iframe src=x>', '- ', '1. ', '> ', '\n', '\n\n', '```', '    ', '| a | b |\n|--|--|\n', '# ', '[x]: y\n'),
      fc.string(), fc.string({ unit: 'binary' }),
    );
    await fc.assert(fc.asyncProperty(fc.array(bit, { maxLength: 14 }), async bits => {
      for (const read of [readMarkdown, readHtml, async (f: Blob) => richOf(await f.text())]) {
        const o = host();
        const data = await read(new Blob([bits.join('')]), o.h);
        const doc = parse(data);
        doc.descendants(n => {
          if (n.type.name === 'image') expect(o.files[n.attrs.src]).toBeDefined();
          for (const m of n.marks) if (m.type.name === 'link') expect(safeHref(m.attrs.href)).toBe(m.attrs.href);
        });
        // And what was read can be written.
        for (const write of [writeMarkdown, writeHtml, writeText]) await write({ name: 'x', data }, o.h);
      }
    }), { numRuns: 1500 });
    expect(await fromHtml('<p>a<script>b</script><style>c</style></p>', host().h)).toEqual({ content: [p('a')] });
  });
});

describe('plain text', () => {
  it('becomes Rich Text: Markdown signs mean what they say, and lines stay lines', () => {
    expect(richOf('\n\nOne\ntwo\n  \n\nThree\n')).toEqual({ content: [p('One', br, 'two'), p('Three')] });
    expect(richOf('')).toEqual({ content: [p()] });
    expect(richOf('# T\n\na **b**\n- x\n- y')).toEqual({ content: [h(1, 'T'), p('a ', t('b', 'bold')), bullets(item(p('x')), item(p('y')))] });
  });

  it('loses no word when it becomes Rich Text and plain again', () => {
    for (const s of ['<b>a</b> <script>x</script>', '[x]: http://a.b "c"', '![alt](http://a.b/c.png)', 'C:\\*dir &amp; a\\_b', '[a](javascript:b)', '| a | b |\n|---|---|\n| 1 | 2 |']) {
      const back = plainText(parse(richOf(s)), true);
      for (const w of s.match(/\w+/g)!) expect(back, s).toContain(w);
    }
    expect(plainText(parse(richOf('see **[the [b] site](http://a.b/c)** or http://d.e')), true)).toBe('see the [b] site <http://a.b/c> or http://d.e');
    expect(plainText(parse(richOf('<b>a</b>\n[x]: y\nC:\\*d &amp;')))).toBe('<b>a</b>\n[x]: y\nC:\\*d &amp;');
  });

  it('writes the words, with the signs of lists and quotes', async () => {
    expect(await writeText({ data: { content: [h(1, 'T'), p('a', br, t('b', 'bold')), bullets(item(p('x'), numbers(2, item(p('y')), item(p('z')))), item(p('w'))), { type: 'quote', content: [p('q'), p('r')] }, p(pic('attachment:a.png', 'dot'))] } }))
      .toBe('T\n\na\nb\n\n- x\n  2. y\n  3. z\n- w\n\n> q\n>\n> r\n\n[dot]\n');
  });

  it('finds out which character set a file is in', async () => {
    const read = (...b: number[]) => decodeText(new Blob([Uint8Array.from(b)]));
    expect(await read(0xef, 0xbb, 0xbf, 0xc3, 0xa9)).toBe('é');
    expect(await read(0xff, 0xfe, 0xe9, 0)).toBe('é');
    expect(await read(0xfe, 0xff, 0, 0xe9)).toBe('é');
    expect(await read(0x63, 0xe9, 0x80)).toBe('cé€');
    expect(await decodeText(new Blob(['<meta charset="shift_jis">', Uint8Array.from([0x8c, 0x8e])]))).toBe('<meta charset="shift_jis">月');
  });
});
