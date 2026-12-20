import { describe, expect, it } from 'vitest';
import type { OutlineItem } from '@chimerikal/plugin-api';
import { docKeyMove, docRows, itemRange } from '../src/docs';

const docs = [
  { id: 'a', kind: 'scene', name: 'Scene' },
  { id: 'b', kind: 'text', name: 'Notes' },
];
const items: Record<string, OutlineItem[]> = {
  a: [{ id: 'sun', name: 'Sun' }, { id: 'grp', name: 'Group', children: [{ id: 'x', name: 'X' }] }, { id: 'tree', name: 'Tree' }],
  b: [],
};
const title = (k: string) => k.toUpperCase();

describe('the Documents tree', () => {
  it('shows a Document with Items open until closed by hand, and Items closed until opened', () => {
    const rows = docRows(docs, d => items[d]!, new Set(), new Set(), title);
    expect(rows.map(r => `${'  '.repeat(r.depth)}${r.name}`)).toEqual(['Scene', '  Sun', '  Group', '  Tree', 'Notes']);
    expect(rows[0]).toMatchObject({ note: 'SCENE', hasChildren: true, expanded: true });
    expect(rows[4]).toMatchObject({ hasChildren: false, expanded: false });
    const opened = docRows(docs, d => items[d]!, new Set(['i:a:grp']), new Set(), title);
    expect(opened.map(r => r.name)).toEqual(['Scene', 'Sun', 'Group', 'X', 'Tree', 'Notes']);
    expect(opened[3]).toMatchObject({ depth: 2, parent: 'i:a:grp', item: 'x' });
    expect(docRows(docs, d => items[d]!, new Set(), new Set(['d:a']), title).map(r => r.name)).toEqual(['Scene', 'Notes']);
  });

  it('moves with the keys as any tree does', () => {
    const rows = docRows(docs, d => items[d]!, new Set(), new Set(), title);
    expect(docKeyMove(rows, undefined, 'ArrowDown')).toEqual({ select: 'd:a' });
    expect(docKeyMove(rows, 'd:a', 'ArrowDown')).toEqual({ select: 'i:a:sun' });
    expect(docKeyMove(rows, 'i:a:sun', 'ArrowLeft')).toEqual({ select: 'd:a' });
    expect(docKeyMove(rows, 'd:a', 'ArrowLeft')).toEqual({ toggle: 'd:a' });
    expect(docKeyMove(rows, 'i:a:grp', 'ArrowRight')).toEqual({ toggle: 'i:a:grp' });
    expect(docKeyMove(rows, 'd:b', ' ')).toBeUndefined();
    expect(docKeyMove(rows, 'd:a', ' ')).toEqual({ toggle: 'd:a' });
    expect(docKeyMove(rows, 'd:a', 'End')).toEqual({ select: 'd:b' });
  });

  it('shows the Document of any row with Enter', () => {
    const rows = docRows(docs, d => items[d]!, new Set(), new Set(), title);
    expect(docKeyMove(rows, 'd:b', 'Enter')).toEqual({ show: 'b' });
    expect(docKeyMove(rows, 'i:a:grp', 'Enter')).toEqual({ show: 'a' });
    expect(docKeyMove(rows, undefined, 'Enter')).toBeUndefined();
  });

  it('selects a range of Items within one Document', () => {
    const rows = docRows(docs, d => items[d]!, new Set(), new Set(), title);
    expect(itemRange(rows, 'a', 'tree', 'sun')).toEqual(['sun', 'grp', 'tree']);
    expect(itemRange(rows, 'a', undefined, 'grp')).toEqual(['grp']);
  });
});
