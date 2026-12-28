/**
 * The values of a Document, however it has them. One of the editor's own kind has them in its data, beside its text.
 * One of another Plugin's has a JSON file too, but its data belongs to that Plugin: only `text` is known of it. Its
 * values are read here from the text, and a change to them goes back into the text and nowhere else. So the Plugin's
 * checks, Properties, Save and Undo stay as they are for that Document.
 *
 * The Selection of such a Document belongs to its kind as well. What is selected here, such as one number, selects the
 * Item of the kind that it stands in.
 */
import type { DataService, EditorClipboard, Json } from '@chimerikal/plugin-api';
import { LANGS, copied, fromText, itemAt, langOf, pasted, placeOf, removed, settle, besideOf, type Copied, type Data } from './code';

export type Change = (data: Data) => Omit<Data, 'lang'> | Json;
export interface Held {
  /** Of another Plugin's kind: its file stays what it is. */
  readonly foreign: boolean;
  /** What the file is called, which says what it is written in. */
  name(): string;
  now(): Data;
  /** One Undo step. Throws if the file cannot hold it. */
  change(label: string, f: Change): void;
  select(id: string | undefined): void;
  /** What is selected, by its id here. */
  selected(): string | undefined;
}

type Host = Pick<DataService, 'get' | 'info' | 'change' | 'select' | 'selection' | 'place' | 'itemAt' | 'kinds'>;

/** Files that hold data, by their endings. */
export const ENDINGS = Object.values(LANGS).map(l => l.ending);

/** Shared by every editor that shows the Document, so that a value has the same id in all of them. */
const read = new Map<string, Data>();
/** Forget Documents that are gone. */
export const forget = (there: (doc: string) => boolean) => [...read.keys()].forEach(d => !there(d) && read.delete(d));

const besideIn = (data: Json | undefined): Data['beside'] => {
  const b = data && typeof data === 'object' && !Array.isArray(data) ? data.beside : undefined;
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Data['beside']) : undefined;
};
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function hold(data: Host, doc: string, own: string): Held {
  const info = data.info(doc);
  const name = () => {
    const n = data.info(doc)?.name ?? '', ending = data.kinds().find(k => k.id === data.info(doc)?.kind)?.extension;
    // One that was not saved yet may go without its ending.
    return ending && !ENDINGS.some(e => n.toLowerCase().endsWith(e)) ? n + ending : n;
  };
  if (info?.kind === own || !info)
    return {
      foreign: false,
      name: () => data.info(doc)?.name ?? '',
      now: () => data.get(doc) as unknown as Data,
      change: (label, f) => data.change(doc, label, (d: Data) => f(d)),
      select: id => data.select(doc, id ? [id] : []),
      selected: () => data.selection(doc).active,
    };

  /** What was selected here last, which may be only a part of the kind's Item. */
  let part: string | undefined;
  const now = (): Data => {
    const its = data.get(doc) as { text?: unknown } | undefined, text = typeof its?.text === 'string' ? its.text : '', beside = besideIn(its as Json);
    const was = read.get(doc);
    if (was && was.text === text && same(was.beside, beside)) return was;
    const next = settle({ ...(was ? { ...was } : {}), text, beside } as unknown as Json, { ...(was ? { was: { ...was } as unknown as Json } : {}), name: name() }) as unknown as Data;
    read.set(doc, next);
    return next;
  };
  /** What `selected` said last, and what for: it is asked at every key, and finding a place reads the file. */
  let said: { data: Data; active: string | undefined; part: string | undefined } | undefined;
  /** The kind's Item that one of the values is in. */
  const itemOf = (id: string) => (p => p && data.itemAt(doc, p.from))(placeOf(now(), id));
  return {
    foreign: true,
    name,
    now,
    change(label, f) {
      const was = now(), next = settle(f(was) as Json, { was: was as unknown as Json, name: name() }) as unknown as Data;
      read.set(doc, next);
      // Which cards are open is not in the file.
      if (next.text === was.text && same(next.beside, was.beside)) return;
      try {
        data.change(doc, label, (d: Record<string, Json>) => {
          const { beside: _, ...rest } = d;
          return { ...rest, text: next.text, ...(next.beside ? { beside: next.beside as Json } : {}) };
        });
      } catch (e) {
        read.set(doc, was);
        throw e;
      }
    },
    select(id) {
      part = id;
      const item = id && itemOf(id);
      if (data.selection(doc).active !== item || data.selection(doc).items.length > 1) data.select(doc, item ? [item] : []);
    },
    selected() {
      const { active } = data.selection(doc), d = now();
      if (said?.data === d && said.active === active && said.part === part) return part;
      const answer = () => ((said = { data: d, active, part }), part);
      if (part !== undefined && placeOf(d, part) && itemOf(part) === active) return answer();
      const p = active === undefined ? undefined : data.place(doc, active);
      part = p && itemAt(d, p.from);
      return answer();
    },
  };
}

/**
 * Cut, Copy and Paste for a Document whose kind knows nothing of its values one by one. With nothing picked, as after
 * Cut, only a paste of what was copied here is for this: it goes back to where it was.
 */
export function clipboardOf(h: Held, picked: string | undefined, done: (what: string | undefined, error?: unknown) => void): EditorClipboard {
  const all = picked === undefined ? [] : [picked];
  /** Where what was copied last was, if that is in here. */
  const back = () => !!clip?.data[0]?.from && !!placeOf(h.now(), clip.data[0].from.id);
  const change = (label: string, f: (d: Data) => { vars: Data['vars']; items?: string[]; schemas?: Record<string, Json> }) => {
    let items: string[] = [];
    try {
      h.change(label, d => {
        const { beside, ...rest } = d, r = f(d);
        items = r.items ?? [];
        return { ...rest, vars: r.vars, ...(r.schemas ? besideOf(beside, r.schemas) : beside ? { beside } : {}) };
      });
      done(items[0]);
    } catch (e) {
      done(undefined, e);
    }
  };
  return {
    empty: picked === undefined,
    copy() {
      const got = copied(h.now(), all);
      if (got) clip = got;
      return got?.text;
    },
    paste(text) {
      const same = !!clip && clip.text.replace(/\r\n?/g, '\n') === text.replace(/\r\n?/g, '\n');
      if (picked === undefined && !(same && back())) return false;
      change('Paste', d => pasted(d, same ? clip!.data : fromText(text, d.lang, true), picked));
    },
    duplicate() {
      const got = copied(h.now(), all);
      if (got) change('Duplicate', d => pasted(d, got.data, picked));
    },
    remove: cut => change(cut ? 'Cut' : 'Delete', d => removed(d, all)),
  };
}
/** What was copied last here: its values, as long as the clipboard still has that text. */
let clip: { data: Copied[]; text: string } | undefined;
