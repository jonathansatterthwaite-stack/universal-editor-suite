// PROTOTYPE: the one grid component (SUITE.md §2, "Cells are values"), the same DOM for both libraries.
export interface GridView { dom: HTMLElement; update(rows: string[][]): void }
let made = 0;
export function gridView(doc: Document, rows: string[][], change: (rows: string[][]) => void, leave: (dir: -1 | 1) => void): GridView {
  let cur = rows;
  const dom = doc.createElement('div');
  dom.className = 'fl-grid';
  dom.dataset.made = String(++made);
  const table = doc.createElement('table');
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-label', 'Table');
  dom.append(table);
  const cells: HTMLInputElement[][] = [];
  const build = () => {
    table.replaceChildren();
    cells.length = 0;
    cur.forEach((row, r) => {
      const tr = table.insertRow();
      cells.push(row.map((v, c) => {
        const i = doc.createElement('input');
        i.value = v;
        i.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}`);
        const td = tr.insertCell();
        td.setAttribute('role', 'gridcell');
        td.append(i);
        i.addEventListener('input', () => { cur = cur.map((x, rr) => (rr === r ? x.map((y, cc) => (cc === c ? i.value : y)) : x)); change(cur); });
        i.addEventListener('keydown', e => {
          if (e.isComposing) return;
          const to = (rr: number, cc: number) => { e.preventDefault(); const t = cells[rr]?.[cc]; if (t) { t.focus(); t.select(); } else leave(rr < 0 || cc < 0 ? -1 : 1); };
          const w = row.length;
          if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) to(r + 1, c);
          else if (e.key === 'ArrowUp' || e.key === 'Enter') to(r - 1, c);
          else if (e.key === 'Tab') { const n = r * w + c + (e.shiftKey ? -1 : 1); n < 0 ? to(-1, 0) : to(Math.floor(n / w), n % w); }
          else if (e.key === 'Escape') { e.preventDefault(); leave(1); }
        });
        return i;
      }));
    });
  };
  build();
  return { dom, update(next) {
    const same = next.length === cur.length && next[0]?.length === cur[0]?.length;
    cur = next;
    if (!same) return build();
    next.forEach((row, r) => row.forEach((v, c) => { const i = cells[r]![c]!; if (i.value !== v) i.value = v; }));
  } };
}
