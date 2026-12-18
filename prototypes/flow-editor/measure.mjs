// PROTOTYPE: bundle sizes, and changes as operations. Run: node prototypes/flow-editor/measure.mjs
import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
const here = new URL('./tmp/', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1');
mkdirSync(here, { recursive: true });
const ENTRY = {
  prosemirror: `export { makePM } from '../../../plugins/flow-spike/src/pm.ts'`,
  lexical: `export { makeLex } from '../../../plugins/flow-spike/src/lex.ts'`,
  tiptap: `import { Editor } from '@tiptap/core'; import StarterKit from '@tiptap/starter-kit'; export const make = el => new Editor({ element: el, extensions: [StarterKit] })`,
};
for (const [n, code] of Object.entries(ENTRY)) {
  writeFileSync(here + n + '.ts', code);
  const r = await build({ logLevel: 'silent', configFile: false, build: { write: false, minify: true, lib: { entry: here + n + '.ts', formats: ['es'], fileName: n } }, define: { 'process.env.NODE_ENV': '"production"' } });
  const js = [r].flat()[0].output.filter(o => o.type === 'chunk').map(o => o.code).join('');
  console.log(n, Math.round(js.length / 1024) + ' KB', Math.round(gzipSync(js).length / 1024) + ' KB gzip');
}
rmSync(here, { recursive: true });

// Random edits on a ProseMirror document, sent through JSON, undone with their inverses.
const { Schema, Slice, Fragment } = await import('prosemirror-model');
const { Transform, Step } = await import('prosemirror-transform');
const schema = new Schema({ nodes: { doc: { content: 'block+' }, paragraph: { group: 'block', content: 'text*' }, grid: { group: 'block', atom: true, attrs: { rows: {} } }, text: {} }, marks: { strong: {} } });
const rnd = n => Math.floor(Math.random() * n);
let steps = 0, refused = 0;
for (let run = 0; run < 2000; run++) {
  const start = schema.node('doc', null, Array.from({ length: 1 + rnd(5) }, () => rnd(4) ? schema.node('paragraph', null, rnd(5) ? schema.text('some words here') : null) : schema.node('grid', { rows: [['a']] })));
  const tr = new Transform(start);
  for (let i = 0; i < 12; i++) {
    const a = rnd(tr.doc.content.size + 1), b = Math.min(tr.doc.content.size, a + rnd(20));
    try { [() => tr.insert(a, schema.text('x')), () => tr.delete(a, b), () => tr.split(a), () => tr.addMark(a, b, schema.mark('strong')), () => tr.setNodeMarkup(a, null, { rows: [['b' + i]] }), () => tr.replace(a, b, new Slice(Fragment.from(schema.text('yy')), 0, 0))][rnd(6)](); } catch { refused++; }
  }
  const sent = tr.steps.map(s => JSON.parse(JSON.stringify(s)));
  let d = start;
  for (const s of sent) d = Step.fromJSON(schema, s).apply(d).doc;
  if (!d.eq(tr.doc)) throw new Error('replay differs');
  for (let i = tr.steps.length - 1; i >= 0; i--) d = Step.fromJSON(schema, JSON.parse(JSON.stringify(tr.steps[i].invert(tr.docs[i])))).apply(d).doc;
  if (!d.eq(start)) throw new Error('undo differs');
  steps += sent.length;
}
console.log(`steps: ${steps} applied from JSON and undone by their inverses, every document equal (${refused} random edits were not possible)`);
const p = schema.node('doc', null, [schema.node('paragraph', null, schema.text('word '.repeat(26000)))]);
console.log('one typed word as a step:', JSON.stringify(new Transform(p).insert(900, schema.text('hello ')).steps).length, 'bytes');
