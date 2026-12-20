import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { shown, textFormat, textKind, typed } from '../src/text';

describe('plain text', () => {
  it('keeps the line endings and the byte order mark of a file', () => {
    expect(shown('\ufeffa\r\nb\rc\n')).toBe('a\nb\nc\n');
    expect(typed('a\r\nb', 'a\nnew\nb')).toBe('a\r\nnew\r\nb');
    expect(typed('\ufeffa\nb', 'a!\nb')).toBe('\ufeffa!\nb');
    // Mixed: a line keeps what it had, and a new one gets what most have.
    expect(typed('1\n2\r\n3\r\n4\n', '1\n2\nnew\n3\n4\n')).toBe('1\n2\r\nnew\r\n3\r\n4\n');
    expect(typed('x1\nx2\r\nx3\r\nx4\n', 'y1\ny2\ny3\ny4\n')).toBe('y1\ny2\r\ny3\r\ny4\n');
    expect(typed('', 'a\nb')).toBe('a\nb');
  });
  it('shows what was typed, and changes nothing when nothing was', () => {
    const text = fc.array(fc.constantFrom('a', 'b', '\r\n', '\n', '\r'), { maxLength: 14 }).chain(p => fc.boolean().map(m => (m ? '\ufeff' : '') + p.join('')));
    fc.assert(
      fc.property(text, text, (old, next) => {
        expect(typed(old, shown(old))).toBe(old);
        expect(shown(typed(old, shown(next)))).toBe(shown(next));
      }),
    );
  });
  it('says which line endings there are, and imports and exports them', async () => {
    const ends = (t: string) => textKind.describe!({ text: t })[0]!.fields.find(f => f.label === 'Line endings')?.value;
    expect(['a', 'a\n', 'a\r\n', 'a\r\nb\n'].map(ends)).toEqual([undefined, 'Unix (LF)', 'Windows (CRLF)', 'Mixed']);
    expect(await textFormat.read!(new Blob(['a\r\nb']), { text: (f: Blob) => f.text() } as never)).toEqual({ text: 'a\r\nb' });
  });
});
