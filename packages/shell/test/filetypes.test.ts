import { describe, expect, it } from 'vitest';
import { endingsIn, fileTypes, giveEnding, openers, readChanges, setEndings, typeOf, writeChanges, type Changes, type Known } from '../src/filetypes';

const KNOWN: Known = {
  editors: [
    { id: 'text', plugin: 'text', title: 'Text Editor', shows: ['text', 'markdown', 'richtext', '*'] },
    { id: 'data', plugin: 'data', title: 'Data Visualizer', shows: ['data'] },
    { id: 'viewer', plugin: 'viewer', title: '3D Viewer', shows: ['scene3d'] },
    { id: 'drawing', plugin: 'drawing', title: 'Drawing Editor', shows: ['scene'] },
    { id: 'outliner', plugin: 'outliner', title: 'Outliner' },
  ],
  kinds: [
    { id: 'text', plugin: 'text', plain: true, extension: '.txt', opens: ['*'] },
    { id: 'markdown', plugin: 'text', plain: true, extension: '.md', opens: ['.markdown'] },
    { id: 'richtext', plugin: 'text', extension: '.richtext.json' },
    { id: 'data', plugin: 'data', plain: true, extension: '.py', opens: ['.json', '.js'] },
    { id: 'rules', plugin: 'game', plain: true, extension: '.rules.json' },
    { id: 'scene3d', plugin: 'viewer', extension: '.3d.json' },
    { id: 'scene', plugin: 'drawing', extension: '.scene.json' },
  ],
  formats: [
    { kind: 'scene3d', extensions: ['.glb', '.fbx'], import: true, opens: true },
    { kind: 'text', extensions: ['.html'], import: true },
  ],
};
const none: Changes = new Map();
const of = (changes: Changes, name: string) => typeOf(fileTypes(KNOWN, changes), name);
const box = (changes: Changes, editor: string) => endingsIn(fileTypes(KNOWN, changes), editor);
const typed = (was: Changes, editor: string, s: string) => setEndings(KNOWN, was, editor, s).changes;

describe('which editor a file opens in', () => {
  it('is what the Plugins say', () => {
    expect(box(none, 'text')).toBe('.txt, .md, .markdown, .rules.json, *');
    expect(box(none, 'data')).toBe('.py, .json, .js');
    expect(box(none, 'viewer')).toBe('.glb, .fbx');
    expect(openers(KNOWN).map(e => e.id)).toEqual(['text', 'data', 'viewer']);
  });
  it('is one that reads such files, before one that shows their text', () => {
    const known = { ...KNOWN, editors: KNOWN.editors.map(e => (e.id === 'data' ? { ...e, shows: ['data', '*.json'] } : e)) };
    expect(typeOf(fileTypes(known, none), 'Units.rules.json')).toEqual({ ending: '.rules.json', kind: 'rules', editor: 'data' });
    // Moved to another editor and back, it stays the Plugin's own kind of file.
    const text = giveEnding(known, none, '.rules.json', 'text');
    expect(typeOf(fileTypes(known, text), 'Units.rules.json')).toEqual({ ending: '.rules.json', kind: 'rules', editor: 'text' });
    expect(giveEnding(known, text, '.rules.json', 'data').size).toBe(0);
  });
  it('goes by the longest ending, and otherwise by the one for any file', () => {
    expect(of(none, 'Units.rules.json')).toMatchObject({ kind: 'rules', editor: 'text' });
    expect(of(none, 'UNITS.JSON')).toMatchObject({ kind: 'data', editor: 'data' });
    expect(of(none, 'readme')).toMatchObject({ kind: 'text', editor: 'text' });
    // Only an ending is no name.
    expect(of(none, '.json')).toMatchObject({ ending: '*' });
  });
  it('is the one the user wrote it in, and only that one', () => {
    const c = typed(none, 'text', `${box(none, 'text')}, json`);
    expect(writeChanges(c)).toBe('.json: text');
    expect(of(c, 'a.json')).toEqual({ ending: '.json', kind: 'text', editor: 'text' });
    expect(box(c, 'data')).toBe('.py, .js');
    // Taken out again, it goes back to its usual one.
    expect(typed(c, 'text', box(none, 'text')).size).toBe(0);
  });
  it('is no longer one it was taken out of', () => {
    const c = typed(none, 'data', '.py .js');
    expect(writeChanges(c)).toBe('.json: -');
    expect(of(c, 'a.json')).toMatchObject({ ending: '*', editor: 'text' });
    expect(typed(c, 'data', '*.py; .JSON; js').size).toBe(0);
    const no = typed(none, 'text', '.txt');
    expect(of(no, 'a.xyz')).toBeUndefined();
    expect(of(no, 'a.md')).toBeUndefined();
  });
  it('becomes the kind of Document that editor is made for', () => {
    expect(of(typed(none, 'data', '.yaml'), 'a.yaml')?.kind).toBe('data');
    expect(of(typed(none, 'viewer', '.step'), 'a.step')?.kind).toBe('scene3d');
    expect(of(typed(none, 'text', '.glb, .html'), 'a.glb')?.kind).toBe('text');
    expect(of(typed(none, 'data', '*'), 'readme')).toMatchObject({ kind: 'data', editor: 'data' });
  });
  it('keeps what was changed for an editor that is not here now, and goes by the usual one', () => {
    const c = readChanges('.json: gone, .md: data');
    expect(of(c, 'a.json')?.editor).toBe('data');
    expect(writeChanges(giveEnding(KNOWN, c, '.md', 'text'))).toBe('.json: gone');
  });
  it('says what is no ending', () => {
    const { changes, not } = setEndings(KNOWN, none, 'data', '.py, .json, .js, a/b, .c++');
    expect(not).toEqual(['a/b']);
    expect(writeChanges(changes)).toBe('.c++: data');
  });
});
