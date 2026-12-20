import { describe, expect, it } from 'vitest';
import { attachmentPath, attachmentsIn } from '../../../packages/shell/src/attachments';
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
    expect(files.filter(f => /\.(json|txt)$/.test(f))).toHaveLength(templates.length);
  });
});
