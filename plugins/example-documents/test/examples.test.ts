import { describe, expect, it } from 'vitest';
import { attachmentPath, attachmentsIn } from '../../../packages/shell/src/attachments';
import { read } from '../../data-visualizer/src/code';
import { templates } from '../src';

const files = Object.keys(import.meta.glob('../project/**/*', { query: '?url' })).map(f => f.slice('../project/'.length));

describe('the example Documents', () => {
  it('have every file they refer to, in the folder and in the template', () => {
    let seen = 0;
    for (const t of templates) {
      const refs = [...attachmentsIn(t.data())];
      expect(Object.keys(t.attachments?.() ?? {}).sort(), t.id).toEqual(refs.sort());
      for (const r of refs) expect(files).toContain(attachmentPath('', r));
      expect(JSON.stringify(t.data())).not.toContain('"src":""');
      seen += refs.length;
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('are all offered', () => {
    expect(files.filter(f => /\.(json|txt|py|md)$/.test(f) && !f.endsWith('.view.json'))).toHaveLength(templates.length);
  });
  it('have data that is all read, with settings that are about it', () => {
    for (const t of templates) {
      const { text, beside } = t.data() as { text?: string; beside?: { schemas: Record<string, { bind: Record<string, string> }> } };
      if (text === undefined || ['examples.notes', 'examples.guide'].includes(t.id)) continue;
      const p = read(text, 'py');
      expect([p.problem, p.more && !text.includes('class ')], t.id).toEqual([undefined, false]);
      for (const s of Object.values(beside?.schemas ?? {})) for (const n of [s.bind.nodes, s.bind.connections]) expect(p.list.map(x => x.name)).toContain(n);
    }
  });
});
