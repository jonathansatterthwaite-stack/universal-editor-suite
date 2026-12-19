/**
 * Printing a Document, and making a PDF of one (docs/PLAN.md §7.11). What is printed is a whole HTML page, or text,
 * from one of the Plugin's formats (`print` in the manifest). The paper and the page numbers are the app's.
 */

/** A host app that can do more than a browser passes its own as `ShellOptions.printer`. */
export interface Printer {
  /** Show the system's print dialog for a page. */
  print(view: Window, page: string): Promise<void>;
  /** The page as a PDF file. Left out where only the print dialog can save one. */
  pdf?(page: string): Promise<Blob>;
}

export const PAPERS = { A4: 'A4', letter: 'Letter', legal: 'Legal', A5: 'A5' };
export type Paper = keyof typeof PAPERS;

/** Letter paper is usual in these places, and A4 nearly everywhere else. */
export function paperOf(language: string): Paper {
  const region = /-([A-Z]{2})\b/.exec(language)?.[1] ?? '';
  return ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'CR', 'GT', 'PA', 'PR', 'SV', 'VE', 'NI', 'DO'].includes(region) ? 'letter' : 'A4';
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A file's text as a page ready to print: what is not HTML already becomes one. Rules the page has itself win. */
export function printable(text: string, o: { name: string; html: boolean; paper: Paper; numbers: boolean }): string {
  const page = o.html
    ? text
    : `<!doctype html>\n<html><head><meta charset="utf-8"><title>${escapeHtml(o.name)}</title><style>pre { margin: 0; font: 10.5pt/1.45 ui-monospace, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }</style></head><body><pre>${escapeHtml(text)}</pre></body></html>`;
  const numbers = o.numbers ? ' @bottom-center { content: counter(page); font: 9pt system-ui, sans-serif; color: #666; }' : '';
  const style = `<style>@page { size: ${o.paper}; margin: 20mm;${numbers} }\n@media print { :root { color-scheme: light; } body { margin: 0; } }</style>`;
  const head = /<head\b[^>]*>/i.exec(page);
  const at = head ? head.index + head[0].length : 0;
  return page.slice(0, at) + style + page.slice(at);
}

const FRAME = 'ck-print';
export const browserPrinter: Printer = {
  async print(view, page) {
    const doc = view.document;
    for (const old of doc.querySelectorAll(`.${FRAME}`)) old.remove();
    const frame = doc.createElement('iframe');
    frame.className = FRAME;
    // Nothing in the page may run. It may show a dialog, which is how it is printed.
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    frame.srcdoc = page;
    const loaded = new Promise(r => frame.addEventListener('load', r, { once: true }));
    doc.body.append(frame);
    await loaded;
    const inside = frame.contentWindow!;
    // The dialog takes the window's title for the top of the sheets and the name of a PDF, not the frame's.
    const was = doc.title, name = inside.document.title;
    if (name) doc.title = name;
    const done = () => {
      if (name && doc.title === name) doc.title = was;
      frame.remove();
    };
    inside.addEventListener('afterprint', () => setTimeout(done));
    view.addEventListener('pointerdown', done, { once: true, capture: true }); // for a browser that does not say when it is done
    inside.focus();
    inside.print();
  },
};
