/**
 * The Outliner's Documents mode without the DOM: every open Document, and under each its Items as its kind lists
 * them (`ctx.data.items`), like Blender's Outliner showing a scene's objects. The editor (index.ts) draws the rows;
 * these functions decide what they are and where the keys move.
 */
import type { DocumentInfo, OutlineItem } from '@chimerikal/plugin-api';

export interface DocRow {
  /** `d:<doc>` for a Document, `i:<doc>:<item>` for an Item. */
  key: string;
  doc: string;
  /** Undefined for the Document's own row. */
  item?: string;
  name: string;
  /** The kind's title for a Document, the Item's type for an Item. */
  note?: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  parent?: string;
}

export const docKey = (doc: string) => `d:${doc}`;
export const itemKey = (doc: string, item: string) => `i:${doc}:${item}`;

/**
 * The rows to show. Documents are in the order they were opened; `open` holds the keys of expanded rows. A
 * Document with Items is open until the user closes it, so example data is in sight from the start
 * (`closed` holds the Documents closed by hand).
 */
export function docRows(
  docs: DocumentInfo[],
  itemsOf: (doc: string) => OutlineItem[],
  open: Set<string>,
  closed: Set<string>,
  kindTitle: (kind: string) => string,
): DocRow[] {
  const out: DocRow[] = [];
  for (const d of docs) {
    const items = itemsOf(d.id);
    const key = docKey(d.id);
    const expanded = items.length > 0 && !closed.has(key);
    out.push({ key, doc: d.id, name: d.name, note: kindTitle(d.kind), depth: 0, hasChildren: items.length > 0, expanded });
    if (!expanded) continue;
    const walk = (list: OutlineItem[], depth: number, parent: string) => {
      for (const it of list) {
        const k = itemKey(d.id, it.id);
        const kids = it.children ?? [];
        const ex = kids.length > 0 && open.has(k);
        out.push({ key: k, doc: d.id, item: it.id, name: it.name, ...(it.type ? { note: it.type } : {}), depth, hasChildren: kids.length > 0, expanded: ex, parent });
        if (ex) walk(kids, depth + 1, k);
      }
    };
    walk(items, 1, key);
  }
  return out;
}

export type DocMove = { select?: string; toggle?: string; show?: string };

/** Where a key press moves in the rows, as in any tree view. */
export function docKeyMove(rows: DocRow[], at: string | undefined, key: string): DocMove | undefined {
  const i = rows.findIndex(r => r.key === at);
  const r = rows[i];
  const to = (k: number) => rows[Math.max(0, Math.min(rows.length - 1, k))]?.key;
  switch (key) {
    case 'ArrowDown': return { select: i < 0 ? to(0) : to(i + 1) };
    case 'ArrowUp': return { select: i < 0 ? to(0) : to(i - 1) };
    case 'Home': return { select: to(0) };
    case 'End': return { select: to(rows.length - 1) };
    case 'ArrowRight':
      if (!r?.hasChildren) return undefined;
      return r.expanded ? { select: rows[i + 1]?.key } : { toggle: r.key };
    case 'ArrowLeft':
      if (!r) return undefined;
      if (r.hasChildren && r.expanded) return { toggle: r.key };
      return r.parent ? { select: r.parent } : undefined;
    case 'Enter':
      return r && { show: r.doc };
    case ' ':
      return r?.hasChildren ? { toggle: r.key } : undefined;
  }
  return undefined;
}

/** The Items of one Document between two rows, for Shift+click. */
export function itemRange(rows: DocRow[], doc: string, a: string | undefined, b: string): string[] {
  const list = rows.filter(r => r.doc === doc && r.item !== undefined);
  const i = list.findIndex(r => r.item === a), j = list.findIndex(r => r.item === b);
  if (i < 0 || j < 0) return [b];
  return list.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.item!);
}
