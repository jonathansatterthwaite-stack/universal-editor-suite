/**
 * Which editor a double-click on a file opens, by the file's ending (docs/PLAN.md §8). The manifests give the usual
 * answer: a kind of Document says which endings it has, and an editor which kinds it shows. Preferences › File Types
 * lists them, and keeps only what the user changed, so the endings of a Plugin that is added later come along.
 * Plain functions; the files of the app's own Documents, such as `.scene.json`, are not asked about here.
 */
import { canShow, editorsFor, reads, type Shower } from './opening';

/** Every text file that no other ending names. */
export const ANY = '*';
/** Of an ending the user took out of its editor: it goes by what holds for any other file. */
const NONE = '-';

interface Kind { id: string; plugin: string; plain?: boolean; binary?: boolean; paintable?: boolean; extension?: string; opens?: string[] }
interface Format { kind: string; extensions: string[]; import?: boolean; opens?: boolean }
export interface Known<E extends Shower = Shower & { title: string }> {
  editors: readonly E[];
  kinds: readonly Kind[];
  formats: readonly Format[];
}
export interface FileType {
  ending: string;
  /** What the file becomes: a kind of Document. */
  kind: string;
  /** The editor it opens in; undefined if no Plugin has one for it. */
  editor?: string;
}

/** What the user changed, by ending: an editor, or `-` for none of its own. */
export type Changes = Map<string, string>;
export const readChanges = (saved: string): Changes =>
  new Map(saved.split(',').flatMap(x => { const m = /^\s*(\*|\.[^\s:]+)\s*:\s*(\S+)\s*$/.exec(x); return m ? [[m[1]!, m[2]!] as const] : []; }));
export const writeChanges = (c: Changes) => [...c].map(([e, to]) => `${e}: ${to}`).join(', ');

/** The kinds an ending is for, as the Plugins say it: one to look at such a file before the one for its text. */
function kindsFor(k: Known, ending: string): string[] {
  const look = k.formats.filter(f => f.import && f.opens && f.extensions.includes(ending)).map(f => f.kind);
  const text = k.kinds.filter(x => x.plain && (x.extension === ending || x.opens?.includes(ending))).map(x => x.id);
  return [...new Set([...look, ...text])];
}

/** The usual table, before anything the user changed. */
export function usual(k: Known): FileType[] {
  const formats = k.formats.filter(f => f.import && f.opens).flatMap(f => f.extensions);
  const endings = new Set([...k.kinds.filter(x => x.plain).flatMap(x => [x.extension ?? '', ...(x.opens ?? [])]), ...formats].filter(Boolean));
  return [...endings].map(ending => {
    const kind = kindsFor(k, ending)[0]!, of = k.kinds.find(x => x.id === kind);
    const editor = of && editorsFor(k.editors, of)[0]?.id;
    return { ending, kind, ...(editor ? { editor } : {}) };
  });
}

/** What an editor makes of a file with this ending that is not one of its own. */
function kindIn(k: Known, editor: Shower, ending: string): string | undefined {
  const of = (id: string) => k.kinds.find(x => x.id === id);
  // Made for it, not only able to show its text.
  const made = (id: string) => editor.shows!.includes(id);
  const known = kindsFor(k, ending);
  return known.find(made)
    ?? known.find(id => reads(editor, of(id)!))
    // A kind that no editor is made for says what the file means to its Plugin: it stays that in every editor.
    ?? known.find(id => canShow(editor, of(id)!) && !k.editors.some(e => e.shows?.includes(id)))
    ?? k.kinds.find(x => x.plain && made(x.id) && x.opens?.includes(ANY))?.id
    ?? k.kinds.find(x => x.plain && made(x.id))?.id
    ?? k.formats.find(f => f.import && f.opens && made(f.kind))?.kind
    ?? known.find(id => canShow(editor, of(id)!))
    ?? k.kinds.find(x => x.plain && x.opens?.includes(ANY) && canShow(editor, x))?.id;
}

/** The table as it is now. An ending of an editor that is not here now goes by the usual one. */
export function fileTypes(k: Known, changes: Changes): FileType[] {
  const out = new Map(usual(k).map(t => [t.ending, t]));
  for (const [ending, to] of changes) {
    if (to === NONE) {
      out.delete(ending);
      continue;
    }
    const editor = k.editors.find(e => e.id === to), kind = editor?.shows && kindIn(k, editor, ending);
    if (kind) out.set(ending, { ending, kind, editor: to });
  }
  return [...out.values()];
}

/** The entry for a file: the longest ending that its name has, or the one for any file. */
export function typeOf(types: readonly FileType[], name: string): FileType | undefined {
  const n = name.toLowerCase();
  return types.filter(t => t.ending !== ANY && n.endsWith(t.ending) && n.length > t.ending.length).sort((a, b) => b.ending.length - a.ending.length)[0] ?? types.find(t => t.ending === ANY);
}

/** The editors files can be given to: those for a kind of Document that a file which is not the app's own can become. */
export const openers = <E extends Shower>(k: Known<E & { title: string }>) =>
  k.editors.filter(e => k.kinds.some(x => x.plain && canShow(e, x)) || k.formats.some(f => f.import && f.opens && e.shows?.includes(f.kind)));

/** What one editor's field in Preferences says. */
export const endingsIn = (types: readonly FileType[], editor: string) =>
  types.filter(t => t.editor === editor).map(t => t.ending).sort((a, b) => Number(a === ANY) - Number(b === ANY)).join(', ');

/** The change that gives an ending to an editor, or takes it out of every one. */
function give(k: Known, changes: Changes, ending: string, editor: string): void {
  const own = usual(k).find(t => t.ending === ending)?.editor ?? NONE;
  editor === own ? changes.delete(ending) : changes.set(ending, editor);
}
export function giveEnding(k: Known, was: Changes, ending: string, editor: string): Changes {
  const out = new Map(was);
  give(k, out, ending, editor);
  return out;
}

/**
 * What an editor's field says, after the user typed in it. An ending that was added leaves the editor that had it, and
 * one that was taken out goes back to its usual editor, or to none if this is that one. `not`: what is no ending.
 */
export function setEndings(k: Known, was: Changes, editor: string, typed: string): { changes: Changes; not: string[] } {
  const words = typed.split(/[\s,;]+/).filter(Boolean), now = new Set<string>(), not: string[] = [];
  for (const w of words) {
    const e = w === ANY ? w : `.${w.replace(/^\*?\.?/, '').toLowerCase()}`;
    e === ANY || /^(\.[\p{L}\p{N}_+~#-]+)+$/u.test(e) ? now.add(e) : not.push(w);
  }
  const changes = new Map(was), types = fileTypes(k, was);
  const had = new Set(types.filter(t => t.editor === editor).map(t => t.ending));
  for (const e of now) if (!had.has(e)) give(k, changes, e, editor);
  for (const e of had) {
    if (now.has(e)) continue;
    changes.delete(e);
    if (usual(k).find(t => t.ending === e)?.editor === editor) changes.set(e, NONE);
  }
  return { changes, not };
}
