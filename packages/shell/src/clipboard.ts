/**
 * Cut, Copy, Paste, Duplicate, Delete and Select All (docs/PLAN.md §7.12), for the Items selected in the Document the
 * user is working on. Its kind says what a copy holds and where a paste goes (`DocumentKind.clipboard`), so it works
 * the same in every editor that shows the Document. While the user is writing, all of it is about the text instead,
 * and the browser does it.
 *
 * What is copied goes to the system's clipboard as text, so it can be pasted in other apps. The Items themselves are
 * remembered here: when the text that is pasted is the text that was copied, they are what is meant.
 */
import type { DataStore } from '@chimerikal/core';
import type { DocumentKind, EditorClipboard, ItemClipboard, Json, MenuItemSpec } from '@chimerikal/plugin-api';

export interface ClipboardHost {
  store: DataStore;
  kind(id: string): DocumentKind | undefined;
  /** Its Items as the Outliner lists them: the first level is what Select All selects. */
  items(doc: string): { id: string; name: string }[];
  run(command: string, args?: unknown): void;
  can(command: string): boolean;
  keys(command: string): string | undefined;
  notify(m: string, o?: { kind?: 'error' | 'info' }): void;
  /** The text the user is writing in, in the window used last. */
  writing(): HTMLElement | undefined;
  /** What the editor worked in does itself, for something in it that is no Item (`EditorInstance.clipboard`). */
  own?(): EditorClipboard | undefined;
  /** The system's clipboard; it may refuse. */
  system: { read(): Promise<string>; write(text: string): Promise<void> };
}

/** What was copied: Items of one kind of Document, or only text. */
export interface Clip {
  kind?: string;
  data?: Json;
  text: string;
}

/**
 * Not in the Keymap: an editor answers to it while its own list or picture has the focus, so that it never deletes what
 * is selected somewhere else.
 */
export const DELETE_KEY = 'Delete';

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createClipboard(h: ClipboardHost) {
  let last: Clip | undefined;
  /** What was selected before and after the last changes, the newest first: Undo selects again what it was before. */
  const selections: { doc: string; was: string[]; now: string[] }[] = [];

  const about = (doc: string | undefined) => {
    const info = doc === undefined ? undefined : h.store.info(doc);
    const clip = info && h.kind(info.kind)?.clipboard;
    return info && clip ? { doc: info.id, kind: info.kind, clip } : undefined;
  };
  const need = (doc: string) => {
    const a = about(doc);
    if (!a) throw new Error(h.store.info(doc) ? 'nothing can be pasted into that Document or removed from it this way' : 'that Document is not open');
    return a;
  };
  /** The Document worked on, if its kind can do this, and what is selected in it. */
  const here = () => {
    const a = about(h.store.active());
    return a && { ...a, items: h.store.selection(a.doc).items, active: h.store.selection(a.doc).active };
  };
  const copyOf = (doc: string, clip: ItemClipboard, items: string[]) => {
    h.store.flush(doc);
    return items.length ? clip.copy(h.store.get(doc) ?? null, items) : undefined;
  };
  /** Whether any of them is still there: Undo may have taken them away since they were selected. */
  const there = (doc: string, items: string[]) => !!copyOf(doc, need(doc).clip, items);
  h.store.onChange(e => {
    if (e.type !== 'data' || e.cause !== 'undo' || !about(e.doc)) return;
    const { doc } = e, now = h.store.selection(doc).items.join('\n');
    const s = selections.find(s => s.doc === doc && s.now.join('\n') === now);
    // Not at once: the editors have to know first that the Items are back.
    if (s && !there(doc, s.now) && there(doc, s.was)) queueMicrotask(() => h.store.info(doc) && h.store.select(doc, s.was));
  });
  const nameOf = (doc: string, items: string[]) => {
    const one = items.length === 1 ? h.kind(h.store.info(doc)!.kind)?.itemName?.(h.store.get(doc) ?? null, items[0]!) : undefined;
    return one ? `“${one}”` : `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
  };
  /** One change to a Document's Items, which its kind may refuse. */
  const change = (doc: string, label: string, edit: (data: Json) => { data: Json; items: string[] }) => {
    const was = h.store.info(doc) ? h.store.selection(doc).items : [];
    let items: string[] = [];
    h.store.flush(doc);
    try {
      h.store.change(doc, label, (data: Json) => {
        const done = edit(data);
        items = done.items;
        return done.data;
      });
    } catch (e) {
      h.notify(`That was not done: ${why(e)}.`, { kind: 'error' });
      return false;
    }
    selections.unshift({ doc, was, now: items });
    selections.length = Math.min(selections.length, 100);
    h.store.select(doc, items);
    return true;
  };

  // ---- the changes: Commands with everything in their arguments ----
  const items = {
    remove: ({ doc, items, label }: { doc: string; items: string[]; label?: string }) =>
      change(doc, label ?? `Delete ${nameOf(doc, items)}`, data => ({ data: need(doc).clip.remove(data, items), items: [] })),
    paste: ({ doc, at, ...from }: { doc: string; at?: string } & ({ items: Json } | { text: string })) =>
      change(doc, 'Paste', data => need(doc).clip.paste(data, 'items' in from ? { data: from.items } : { text: from.text }, at)),
    duplicate({ doc, items }: { doc: string; items: string[] }) {
      const { clip } = need(doc), got = copyOf(doc, clip, items);
      return !!got && change(doc, `Duplicate ${nameOf(doc, items)}`, data => clip.paste(data, { data: got.data }, items.at(-1)));
    },
  };

  // ---- what the keys and menus do: work out what is meant, and run one of those ----
  /** Remember the selected Items, and give the text to put on the clipboard. */
  function take(): string | undefined {
    const own = h.own?.();
    if (own) return own.copy();
    const a = here(), got = a && copyOf(a.doc, a.clip, a.items);
    if (!got) return undefined;
    last = { kind: a.kind, data: got.data, text: got.text };
    return got.text;
  }
  const cutAway = () => {
    const own = h.own?.();
    if (own) return own.remove(true);
    const a = here();
    if (a && there(a.doc, a.items)) h.run('items.delete', { doc: a.doc, items: a.items, label: `Cut ${nameOf(a.doc, a.items)}` });
  };
  /** Paste text into the Document worked on, as the Items it came from if they were copied here. */
  function put(text: string): boolean {
    const own = text ? h.own?.() : undefined;
    if (own && own.paste(text) !== false) return true;
    const a = here();
    if (!a || !text) return false;
    const to = { doc: a.doc, ...(a.active !== undefined && there(a.doc, [a.active]) ? { at: a.active } : {}) };
    // Line endings may change on the way.
    const same = last && last.text.replace(/\r\n?/g, '\n') === text.replace(/\r\n?/g, '\n');
    h.run('items.paste', same && last!.kind === a.kind ? { ...to, items: structuredClone(last!.data) } : { ...to, text });
    return true;
  }
  const native = (el: HTMLElement, what: string) => {
    el.focus({ preventScroll: true });
    return el.ownerDocument.execCommand(what);
  };

  const edit = {
    async copy(cut = false) {
      const el = h.writing();
      if (el) return void native(el, cut ? 'cut' : 'copy');
      const text = take();
      if (text === undefined) return;
      try {
        await h.system.write(text);
      } catch {
        // It can still be pasted here.
      }
      if (cut) cutAway();
    },
    async paste() {
      const el = h.writing();
      let text: string;
      try {
        text = await h.system.read();
      } catch {
        if (el || !last) return h.notify(`The app may not read the clipboard. Press ${h.keys('edit.paste') ?? 'Ctrl+V'} instead.`, { kind: 'error' });
        text = last.text;
      }
      if (!el) return void put(text);
      el.focus({ preventScroll: true });
      // As if the user pressed the keys: an editor may do more with it than put in the letters.
      const view = el.ownerDocument.defaultView as Window & typeof globalThis;
      const clipboardData = new view.DataTransfer();
      clipboardData.setData('text/plain', text);
      if (el.dispatchEvent(new view.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))) el.ownerDocument.execCommand('insertText', false, text);
    },
    duplicate() {
      const own = h.own?.();
      if (own) return own.duplicate();
      const a = here();
      if (a && there(a.doc, a.items)) h.run('items.duplicate', { doc: a.doc, items: a.items });
    },
    remove() {
      const el = h.writing(), a = here();
      if (el) native(el, 'delete');
      else if (h.own?.()) h.own()!.remove();
      else if (a && there(a.doc, a.items)) h.run('items.delete', { doc: a.doc, items: a.items });
    },
    selectAll() {
      const el = h.writing(), a = here();
      if (el) native(el, 'selectAll');
      else if (h.own?.()?.all) h.own()!.all!();
      else if (a) h.store.select(a.doc, h.items(a.doc).map(i => i.id));
    },
  };

  /** What can be done now, for `when`. */
  const when = () => {
    const text = !!h.writing(), a = here();
    const own = text ? undefined : h.own?.();
    if (own) return { 'edit.can': !own.empty, 'edit.canPaste': true, 'edit.canDuplicate': !own.empty, 'edit.canSelectAll': !!own.all || !!a?.clip.many };
    return { 'edit.can': text || !!a?.items.length, 'edit.canPaste': text || !!a, 'edit.canDuplicate': !text && !!a?.items.length, 'edit.canSelectAll': text || !!a?.clip.many };
  };

  /** The browser's own events, which come with the keys: only they may use the clipboard without asking. */
  function listen(doc: Document, isText: (el: Element | null) => boolean): () => void {
    const busy = (e: Event) => e.defaultPrevented || isText(doc.activeElement);
    const copy = (e: ClipboardEvent) => {
      // Text that is marked anywhere on the page is what the user sees they are copying.
      if (busy(e) || doc.getSelection()?.isCollapsed === false) return;
      const text = take();
      if (text === undefined || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
      if (e.type === 'cut') cutAway();
    };
    const paste = (e: ClipboardEvent) => {
      if (!busy(e) && put(e.clipboardData?.getData('text/plain') ?? '')) e.preventDefault();
    };
    doc.addEventListener('copy', copy);
    doc.addEventListener('cut', copy);
    doc.addEventListener('paste', paste);
    return () => {
      doc.removeEventListener('copy', copy);
      doc.removeEventListener('cut', copy);
      doc.removeEventListener('paste', paste);
    };
  }

  /** The same for an editor's right-click menu; nothing for a Document whose Items cannot be copied. */
  const menu = (o: { delete?: boolean } = {}): MenuItemSpec[] =>
    !here() && !h.own?.() ? [] : ([['edit.cut', 'Cut'], ['edit.copy', 'Copy'], ['edit.paste', 'Paste'], ['edit.duplicate', 'Duplicate'], ...(o.delete === false ? [] : [['edit.delete', 'Delete']])] as [string, string][]).map(([id, label]) => {
      const detail = h.keys(id) ?? (id === 'edit.delete' ? DELETE_KEY : undefined);
      return { label, ...(detail ? { detail } : {}), disabled: !h.can(id), run: () => h.run(id) };
    });

  return { items, edit, when, listen, menu };
}
