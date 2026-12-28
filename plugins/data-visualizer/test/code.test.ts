import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Json } from '@chimerikal/plugin-api';
import { canon, itemAt, langOf, placeOf, read, readValue, reordered, rewrite, settle, translated, usedElsewhere, write, type Binding, type Coll, type Data, type Item, type Lang, type Value } from '../src/code';

const doc = (text: string, name = 'a.py') => settle({ text }, { name }) as unknown as Data;
/** What is shown of a file, one line for each Binding. */
const shows = (text: string, name?: string) => doc(text, name).vars.map(v => `${v.name}=${canon(v)}`);
const after = (d: Data, change: (d: Data) => void, name = `a.${d.lang}`) => {
  const next = structuredClone(d);
  change(next);
  return settle(next as unknown as Json, { was: d as unknown as Json, name }) as unknown as Data;
};
let n = 0;
const item = (v: Value, k?: Value) => ({ id: `n${++n}`, ...(k === undefined ? {} : { k }), v });

describe('reading', () => {
  it('finds the collections given to a name, and nothing else', () => {
    const py = `"""A program. x = [1]"""
import os
MAX = 10
scores = [12, 7, -3, 1_000, 0x1F, 1.5e3, .5]  # a comment
point: tuple[int, int] = (3, 4)
one = (5,)
not_one = (5)
tags = {'red', "blue"}
empty, other = [], []
none = set()
ages = {'ana': 31, 2: None, (1, 2): True}
def f():
    inside = [1]
    return inside
scores.append(4)
made = [x for x in scores]
called = list(scores)
later = [
    1,
    'a' 'b',  # joined
]
`;
    expect(shows(py)).toEqual([
      'scores=list(12,7,-3,1000,31,1500,0.5)', 'point=tuple(3,4)', 'one=tuple(5)', 'tags=set("red","blue")', 'none=set()',
      'ages=dict("ana":31,2:null,tuple(1,2):true)', 'later=list(1,"ab")',
    ]);
  });
  it('keeps code it cannot know as code', () => {
    expect(shows(`c = {'home': os.getcwd(), 'n': 1 + 2, 'f': f"{x}", 'big': 12345678901234567890, 'b': b'x', 'if': a if b else c}`)).toEqual([
      'c=dict("home":<os.getcwd()>,"n":<1 + 2>,"f":<f"{x}">,"big":<12345678901234567890>,"b":<b\'x\'>,"if":<a if b else c>)',
    ]);
    expect(shows(`a = [*b, 1]\nb = [lambda x, y: x]\nc = {**d}\nd = {'a': 1, 'a': 2}\ne = [1]`)).toEqual(['e=list(1)']);
  });
  it('takes a Record from a call with fields, and no other call', () => {
    expect(shows(`class Item: pass\na = Creature(name='Sprig', moves=['Tackle'])\nb = open(file='x')\nc = Thing()\nd = Item()\ne = Thing(1)\nf = LinkedList('A', 'B')`)).toEqual([
      'a=recordCreature("name":"Sprig","moves":list("Tackle"))', 'd=recordItem()', 'f=linked("A","B")',
    ]);
  });
  it('reads text as Python does', () => {
    expect(shows(String.raw`s = ['a\n\x41\u00e9\101', r'\d', '\d', "it's", '''two
lines''', u'x']`)).toEqual([`s=list(${['a\nAéA', '\\d', '\\d', "it's", 'two\nlines', 'x'].map(x => JSON.stringify(x)).join()})`]);
  });
  it('reads JavaScript', () => {
    expect(shows(`// data
import x from 'y';
const scores = [1, 2, /* two */ 3,];
export const ages = new Map([['ana', 31], [2, null]]);
let tags = new Set(['a']), more = [1];
const point = Object.freeze([3, 4]);
const who = { name: "Ana", 'last name': 'B', 3: [1], f: () => [1, 2], r: /[,"]/ };
const spread = [...scores];
const short = { scores };
const t = [\`a\`, \`\${x}\`]
function f() { const inside = [1]; }
const route = new LinkedList('A');
`, 'a.js')).toEqual([
      'scores=list(1,2,3)', 'ages=dict("ana":31,2:null)', 'point=tuple(3,4)',
      'who=record("name":"Ana","last name":"B","3":list(1),"f":<() => [1, 2]>,"r":</[,"]/>)', 't=list("a",<`${x}`>)', 'route=linked("A")',
    ]);
  });
  it('reads JSON by its keys, or as one', () => {
    expect(shows('{"a": [1], "b": {"c": null}}', 'a.json')).toEqual(['a=list(1)', 'b=dict("c":null)']);
    expect(shows('{"a": [1], "b": 2}', 'a.json')).toEqual(['data=dict("a":list(1),"b":2)']);
    expect(shows('[1, 2]', 'a.json')).toEqual(['data=list(1,2)']);
    expect(read('{\n"a": [1,\n]}', 'json').problem).toEqual({ line: 3, message: 'there is a comma too many before this' });
    expect(read('{"a": 1 "b": 2}', 'json').problem?.message).toMatch(/comma before/);
    expect(read('{a: 1}', 'json').problem?.message).toMatch(/double quotes/);
    expect(read('[1,2', 'json').problem?.message).toMatch(/missing at the end/);
    expect(shows('', 'a.json')).toEqual([]);
  });
  it('goes by the ending', () => {
    expect([langOf('a.py'), langOf('A.JSON'), langOf('x.data.js'), langOf('Data')]).toEqual(['py', 'json', 'js', 'py']);
  });
  it('says where a bracket is missing, and shows the rest', () => {
    const d = read('a = [1]\nb = [1,\nc = [2]\n', 'py');
    expect(d.problem?.line).toBe(2);
    expect(d.list.map(s => s.name)).toEqual(['a']);
  });
  it('never gets stuck, on any text', () => {
    const bits = fc.array(fc.constantFrom('a', ' = ', '[', ']', '(', ')', '{', '}', "'", '"', '`', '\\', '#', '//', '/*', '\n', '\r\n', ',', ':', '1', '.', '-', ' ', '${', "'''", 'new Map', 'const ', 'set(', 'A(', '/', 'for ', ';'), { maxLength: 40 });
    fc.assert(fc.property(bits, fc.constantFrom<Lang>('py', 'js', 'json'), (b, lang) => {
      const text = b.join('');
      for (const s of read(text, lang).list) expect(s.to).toBeGreaterThan(s.from);
    }), { numRuns: 20000 });
  });
});

describe('writing', () => {
  const py = `# What the party has.
from types import SimpleNamespace

class Creature(SimpleNamespace):
    pass

scores = [12, 7, 31]   # by day

party = [
    # the first one
    Creature(name='Sprig', level=12),  # green
    Creature(name="Emberkit", level=9)
]

def total():
    return sum(scores)
`;
  it('changes only the value that changed', () => {
    const d = doc(py);
    const e = after(d, x => {
      x.vars[0]!.items[1]!.v = 8;
      (x.vars[1]!.items[1]!.v as Coll).items[1]!.v = 10;
    });
    expect(e.text).toBe(py.replace('12, 7, 31', '12, 8, 31').replace('level=9', 'level=10'));
    expect(e.vars.map(v => v.items.map(i => i.id))).toEqual(d.vars.map(v => v.items.map(i => i.id)));
  });
  it('puts Items in and takes them out', () => {
    const d = doc(py);
    expect(after(d, x => void x.vars[0]!.items.push(item(5))).text).toContain('scores = [12, 7, 31, 5]   # by day');
    expect(after(d, x => void x.vars[0]!.items.shift()).text).toContain('scores = [7, 31]   # by day');
    expect(after(d, x => void x.vars[0]!.items.splice(0)).text).toContain('scores = []   # by day');
    const sprout = item({ id: 'r', kind: 'record', type: 'Creature', items: [item("Sprout's", 'name')] });
    expect(after(d, x => void x.vars[1]!.items.push(sprout)).text).toContain(`level=9),\n    Creature(name="Sprout's")\n]`);
    expect(after(d, x => void x.vars[1]!.items.shift()).text).toContain(`party = [\n    # the first one\n    Creature(name="Emberkit", level=9)\n]`);
    expect(after(d, x => void x.vars[1]!.items.pop()).text).toContain(`level=12)  # green\n]`);
  });
  it('moves an Item with its comment', () => {
    const e = after(doc('a = [\n    1,  # one\n    2,  # two\n    3\n]\n'), x => void x.vars[0]!.items.reverse());
    expect(e.text).toBe('a = [\n    3,\n    2,  # two\n    1  # one\n]\n');
  });
  it('adds and deletes Bindings', () => {
    const d = doc(py);
    const gone = after(d, x => void x.vars.shift());
    expect(gone.text).toBe(py.replace('scores = [12, 7, 31]   # by day\n\n', ''));
    const more = after(d, x => void x.vars.push({ id: 'l', name: 'route', kind: 'linked', items: [item('A')] }));
    expect(more.text).toContain(`\nroute = LinkedList('A')\n`);
    expect(more.text.indexOf('class LinkedList(list)')).toBeLessThan(more.text.indexOf('route ='));
    expect(more.text.indexOf('class LinkedList(list)')).toBeGreaterThan(0);
    expect(more.text.match(/class Creature/g)).toHaveLength(1);
    expect(after(doc(''), x => void x.vars.push({ id: 'l', name: 'items', kind: 'list', items: [item(5)] })).text).toBe('items = [5]\n');
  });
  it('keeps line endings and the mark in front', () => {
    const e = after(doc('\ufeffa = [\r\n  1,\r\n]\r\n'), x => (x.vars[0]!.items.push(item(2)), x.vars.push({ id: 'b', name: 'b', kind: 'set', items: [] })));
    expect(e.text).toBe('\ufeffa = [\r\n  1,\r\n  2,\r\n]\r\n\r\nb = set()\r\n');
  });
  it('writes a Set without Items as one', () => {
    const e = after(doc('a = {1}\n'), x => void x.vars[0]!.items.pop());
    expect(e.text).toBe('a = set()\n');
    expect(after(e, x => void x.vars[0]!.items.push(item(2))).text).toBe('a = {2}\n');
  });
  it('keeps JSON as it was laid out', () => {
    const d = doc('{\n  "a": [1, 2],\n  "b": {"c": 1}\n}', 'a.json');
    const e = after(d, x => {
      x.vars[0]!.items.push(item({ id: 's', kind: 'set', items: [item(true)] }));
      (x.vars[1]!.items as Coll['items']).push(item(null, 'd'));
      x.vars.push({ id: 'n', name: 'new one', kind: 'tuple', items: [item(1)] });
    });
    expect(e.text).toBe('{\n  "a": [1, 2, [true]],\n  "b": {"c": 1, "d": null},\n  "new one": [1]\n}');
    expect(e.vars.map(v => v.kind)).toEqual(['list', 'dict', 'list']);
    expect(() => after(doc('[1]', 'a.json'), x => void x.vars.push({ id: 'n', name: 'b', kind: 'list', items: [] }))).toThrow(/no place/);
  });
  it('reads JSON with comments, and keeps them', () => {
    const text = `\ufeff// Units. Not "names": [1].
{
  "units": [
    // The first one.
    { "id": "scout", "hp": 40 }, // cheap
    /* { "id": "old" }, */
    { "id": "tank", /* heavy */ "hp": 170, "note": "// no comment" }
  ],

  // Made of the others.
  "sides": [["scout", "tank"]] // two
} // the end
`;
    const d = doc(text, 'a.json');
    expect(shows(text, 'a.json')).toEqual(['units=list(dict("id":"scout","hp":40),dict("id":"tank","hp":170,"note":"// no comment"))', 'sides=list(list("scout","tank"))']);
    const units = (x: Data) => x.vars[0]!.items, field = (it: Item, k: string) => (it.v as Coll).items.find(f => f.k === k)!;
    expect(after(d, x => void (field(units(x)[1]!, 'hp').v = 200)).text).toBe(text.replace('170', '200'));
    expect(after(d, x => void units(x).push(item({ id: 's', kind: 'dict', items: [item('jeep', 'id')] }))).text).toBe(text.replace('comment" }\n', 'comment" },\n    { "id": "jeep" }\n'));
    // What goes takes the comment on its own line along, and no other.
    expect(after(d, x => void units(x).shift()).text).toBe(text.replace('{ "id": "scout", "hp": 40 }, // cheap\n    ', ''));
    expect(after(d, x => void x.vars.reverse()).text).toMatch(/Units\. Not[^]*Made of the others[^]*"sides"[^]*The first one[^]*the end/);
    // Another language has no place for them, and that is said.
    expect(translated(d, 'py').lost).toEqual(['comments and other code']);
    expect(read('{ "a": [1] /* open', 'json').problem?.message).toMatch(/missing at the end/);
    expect(shows('# a\n{"a": [1]}', 'a.json')).toEqual([]);
  });
  it('writes names the language takes', () => {
    const e = after(doc(''), x => void x.vars.push({ id: 'n', name: 'my list', kind: 'list', items: [] }, { id: 'm', name: 'class', kind: 'list', items: [] }));
    expect(e.vars.map(v => v.name)).toEqual(['my_list', 'class_']);
  });

  const scalar: fc.Arbitrary<Value> = fc.oneof(fc.string({ unit: 'binary', maxLength: 6 }), fc.constantFrom("it's", '"', '\\', '\n', '# x', '// y', '${a}', ', ', '\u2028', '\ud800'), fc.integer(), fc.double({ noNaN: true, noDefaultInfinity: true }).map(x => x || 0), fc.boolean(), fc.constant(null));
  const value: fc.Arbitrary<Value> = fc.letrec<{ v: Value }>(tie => ({
    v: fc.oneof({ maxDepth: 3, depthSize: 'small' }, scalar, fc.tuple(fc.constantFrom('list', 'tuple', 'set', 'dict', 'record', 'linked') as fc.Arbitrary<Coll['kind']>, fc.uniqueArray(fc.tuple(scalar, tie('v')), { maxLength: 4, selector: x => `${canon(x[0])}` })).map(([kind, list]): Value => ({
      id: `n${++n}`, kind, ...(kind === 'record' ? { type: 'Thing' } : {}),
      items: kind === 'set' ? list.map(x => item(x[0])) : list.map(([k, v], i) => (kind === 'dict' ? item(v, k) : kind === 'record' ? item(v, `f${i}`) : item(v))),
    }))),
  })).v;
  const bindings = fc.uniqueArray(fc.tuple(fc.constantFrom('a', 'b', 'c', 'd'), value.filter(v => !!v && typeof v === 'object')), { selector: x => x[0], maxLength: 4 }).map(l => l.map(([name, v]) => ({ ...(v as Coll), name }) as Binding));
  const said = (d: Data) => d.vars.map(v => `${v.name}=${canon(v)}`);

  it('reads back what it wrote, in each language', () => {
    fc.assert(fc.property(bindings, fc.constantFrom('a.py', 'a.js', 'a.json'), (vars, name) => {
      const d = settle({ vars } as unknown as Json, { name }) as unknown as Data;
      const again = doc(d.text, name);
      expect(said(again)).toEqual(said(d));
      if (name === 'a.py') expect(said(d)).toEqual(vars.map(v => `${v.name}=${canon(v)}`));
      expect(settle(d as unknown as Json, { name })).toBe(d);
    }), { numRuns: 1500 });
  });
  it('gets from any values to any others, and keeps the comments of what stays', () => {
    const noise = fc.constantFrom('', '# a comment\n', '\nx = 1\n\n', 'def f():\n    a = [1]\n');
    /** Other values made from these: Items moved, taken out, put in and changed. */
    const change = fc.array(fc.tuple(fc.nat(), fc.constantFrom('cut', 'put', 'set', 'swap', 'drop', 'in', 'name', 'key', 'order'), fc.nat(), value), { minLength: 1, maxLength: 4 });
    fc.assert(fc.property(bindings, noise, fc.constantFrom('a.py', 'a.js', 'a.json'), change, fc.boolean(), (vars, more, name, edits, crlf) => {
      const made = settle({ vars } as unknown as Json, { name }) as unknown as Data;
      let text = name === 'a.py' ? more + made.text + more : name === 'a.json' && more ? `// a comment\n${made.text.replace(/\n/g, ' // of this line\n')}` : made.text;
      if (crlf) text = text.replace(/\n/g, '\r\n');
      const d = doc(text, name);
      const keyed = (c: Coll) => c.kind === 'dict' || c.kind === 'record';
      const e = after(d, x => {
        for (const [a, op, b, v] of edits) {
          if (!x.vars.length) return;
          const i = a % x.vars.length;
          if (op === 'drop') return void x.vars.splice(i, 1);
          if (op === 'order') {
            x.vars.splice(b % x.vars.length, 0, ...x.vars.splice(i, 1));
            continue;
          }
          if (op === 'name') {
            x.vars[i]!.name = `called${b % 5}`;
            continue;
          }
          let c: Coll = x.vars[i]!;
          if (op === 'in') c = (c.items.find(it => it.v && typeof it.v === 'object' && 'items' in it.v)?.v as Coll) ?? c;
          if (c.kind === 'set') {
            if (op === 'cut') c.items.splice(b % (c.items.length || 1), 1);
            continue;
          }
          const at = b % (c.items.length || 1);
          if (op === 'key') {
            if (keyed(c) && !c.type && c.items[at]) c.items[at]!.k = `new${++n}`;
          } else if (op === 'cut') c.items.splice(at, 1);
          else if (op === 'put' || op === 'in') c.items.splice(at, 0, keyed(c) ? item(v, `new${++n}`) : item(v));
          else if (op === 'swap') c.items.push(...c.items.splice(0, at));
          else if (c.items[at]) c.items[at]!.v = v;
        }
      }, name);
      const want = settle({ vars: [] } as unknown as Json, { name }) as unknown as Data;
      expect(want.vars).toEqual([]);
      // The text says what the values say, and reading it again changes nothing.
      expect(said(doc(e.text, name))).toEqual(said(e));
      if (name === 'a.py' && more) expect(e.text.replace(/\r/g, '').split(more.trim()).length).toBeGreaterThanOrEqual(3);
    }), { numRuns: 3000 });
  });

  it('makes Python that Python can run', async () => {
    // The types of Node are not for the app's code.
    const { execFileSync } = (await import('node:child_process' as string)) as { execFileSync(file: string, args: string[], o: { input: string; encoding: string }): string };
    const vars = [
      { $: 'party', v: { id: 'p', kind: 'list', items: [item({ id: 'c', kind: 'record', type: 'Creature', items: [item("it's\n\u2028\\", 'name')] })] } },
      { $: 'route', v: { id: 'r', kind: 'linked', items: [item('A'), item('B')] } },
      { $: 'tags', v: { id: 't', kind: 'set', items: [] } },
      { $: 'one', v: { id: 'o', kind: 'tuple', items: [item(1)] } },
    ].map(x => ({ ...x.v, name: x.$ })) as Binding[];
    const text = write(vars, 'py');
    let python: string;
    try {
      python = execFileSync('python', ['-I', '-c', 'import sys; exec(sys.stdin.read()); print(party[0].name == "it\'s\\n\\u2028\\\\", list(route), tags, one)'], { input: text, encoding: 'utf8' });
    } catch (e) {
      if ((e as { code?: string }).code === 'ENOENT') return;
      throw e;
    }
    expect(python.trim()).toBe("True ['A', 'B'] set() (1,)");
  });
});

describe('another name', () => {
  const named = (text: string, name: string, f: (d: Data) => void) => after(doc(text, name), f, name).text;
  it('goes to a collection where it stands, and leaves the rest of the file', () => {
    const py = '# The party\nparty = [1, 2]  # two\nother = {"a": [1]}\nprint(party)\n';
    expect(named(py, 'a.py', d => void (d.vars[0]!.name = 'team'))).toBe(py.replace('party = ', 'team = '));
    expect(named("export const a = [ 'const' ];\nconst b = [];\n", 'a.js', d => void (d.vars[0]!.name = 'c'))).toBe("export const c = [ 'const' ];\nconst b = [];\n");
    expect(named('{ "a": [1],\n  "b" : [ 2 ] }', 'a.json', d => void (d.vars[1]!.name = 'my "b"'))).toBe('{ "a": [1],\n  "my \\"b\\"" : [ 2 ] }');
    // At once with a change of what it holds, and one that takes the old name.
    expect(named('a = [1]\nb = [2]\n', 'a.py', d => void ((d.vars[0]!.name = 'b'), (d.vars[1]!.name = 'a'), (d.vars[0]!.items[0]!.v = 9)))).toContain('= [9]');
  });
  it('is one the language takes', () => {
    expect(named('a = [1]\n', 'a.py', d => void (d.vars[0]!.name = 'my class'))).toBe('my_class = [1]\n');
    expect(named('a = [1]\n', 'a.py', d => void (d.vars[0]!.name = 'class'))).toBe('class_ = [1]\n');
  });
  it('has no place in a JSON file that is one list', () => {
    expect(() => named('[1]', 'a.json', d => void (d.vars[0]!.name = 'b'))).toThrow();
    expect(named('[1]', 'a.json', d => void (d.vars[0]!.items[0]!.v = 2))).toBe('[2]');
  });
  it('goes to a key where it stands, with the comments in what it holds', () => {
    const py = "d = {\n    'a': [1,  # one\n          2],\n    'b': 3,\n}\n";
    expect(named(py, 'a.py', d => void (d.vars[0]!.items[0]!.k = 'first'))).toBe(py.replace("'a'", "'first'"));
    expect(named('const o = { a: 1, b: 2 };\n', 'a.js', d => void (d.vars[0]!.items[1]!.k = 'the b'))).toBe('const o = { a: 1, "the b": 2 };\n');
    expect(named("const m = new Map([['a', 1]]);\n", 'a.js', d => void (d.vars[0]!.items[0]!.k = 'z'))).toBe("const m = new Map([['z', 1]]);\n");
  });
  it('is followed by the Graph settings, from the cards and from the text', () => {
    const d = { ...doc('n = {"a": {"x": 1}}\ne = []\n'), beside: { schemas: { 'n|e': { bind: { nodes: 'n', connections: 'e' } } } } };
    const want = { 'n2|e': { bind: { nodes: 'n2', connections: 'e' } } };
    expect(after(d, x => void (x.vars[0]!.name = 'n2')).beside!.schemas).toEqual(want);
    expect(after(d, x => void (x.text = x.text.replace('n =', 'n2 ='))).beside!.schemas).toEqual(want);
  });
  it('takes the connections of a node along', () => {
    const graph = (text: string, bind: object) => ({ ...doc(text), beside: { schemas: { 'n|e': { bind: { nodes: 'n', connections: 'e', from: 'from', to: 'to', ...bind }, progress: { bind: 'done' } } } } });
    const d = graph("n = {'a': {'x': 'a'}, 'b': {}}\ne = [{'from': 'a', 'to': 'b', 'requires': ['a'], 'when': 'a'}]  # links\ndone = {'a'}\n", {});
    expect(after(d, x => void (x.vars[0]!.items[0]!.k = 'z')).text).toBe("n = {'z': {'x': 'a'}, 'b': {}}\ne = [{'from': 'z', 'to': 'b', 'requires': ['z'], 'when': 'a'}]  # links\ndone = {'z'}\n");
    const list = graph("n = [{'id': 1}, {'id': 2}]\ne = [{'from': 1, 'to': 2}]\ndone = {1}\n", { key: 'id' });
    expect(after(list, x => void ((x.vars[0]!.items[0]!.v as Coll).items[0]!.v = 7)).text).toBe("n = [{'id': 7}, {'id': 2}]\ne = [{'from': 7, 'to': 2}]\ndone = {7}\n");
    // A node that goes is not one with another key.
    expect(after(d, x => void x.vars[0]!.items.splice(0, 1)).text).toContain("'from': 'a'");
  });
  it('is missed by other code that uses the old one', () => {
    const uses = (text: string) => usedElsewhere({ text, lang: 'py' }, 'a');
    expect(usedElsewhere({ text: 'const a = [1];\nf([...a]);\n', lang: 'js' }, 'a')).toBe(true);
    expect([uses('a = [1]\nprint(a)\n'), uses("a = ['a']\n# a\nb = ['a']\n"), uses('a = [1]\nprint(x.a)\n')]).toEqual([true, false, false]);
  });
});

describe('another order', () => {
  const to = (text: string, names: string, lang: 'py' | 'js' = 'py') => {
    const r = reordered(text, lang, names.split(' '));
    return 'text' in r ? r.text : r.stuck;
  };
  it('moves a collection with its comments, and keeps the empty lines tidy', () => {
    expect(to('a = [1]\nb = [2]  # two\nc = [3]\n', 'b a c')).toBe('b = [2]  # two\na = [1]\nc = [3]\n');
    expect(to('# one\na = [1]\n\n# two\n# more\nb = {\n    1: 2,\n}\n\nc = [3]', 'b a c')).toBe('# two\n# more\nb = {\n    1: 2,\n}\n\n# one\na = [1]\n\nc = [3]');
    expect(to('a = [1]\n\nb = [2]\n\nc = [3]\n', 'b c a')).toBe('b = [2]\n\nc = [3]\n\na = [1]\n');
    expect(to('a = [1]\r\nb = [2]\r\nc = {\r\n  1,\r\n}\r\n', 'c a b')).toBe('c = {\r\n  1,\r\n}\r\n\r\na = [1]\r\nb = [2]\r\n');
    expect(to('import x\n\n# one\na = [1]\n\nb = [2]\nc = [3]\n', 'c a b')).toBe('import x\n\nc = [3]\n\n# one\na = [1]\n\nb = [2]\n');
    expect(to('/** One */\nconst a = [1];\n// Two\nexport const b = [2]; // 2\n', 'b a', 'js')).toBe('// Two\nexport const b = [2]; // 2\n/** One */\nconst a = [1];\n');
    expect(to('a = [1]\nb = [2]\nc = [3]\nd = [4]\n', 'd c b a')).toBe('d = [4]\nc = [3]\nb = [2]\na = [1]\n');
  });
  it('leaves what is said about the whole file at the top', () => {
    expect(to('#!/usr/bin/env python\n# The party.\na = [1]\nb = [2]\n', 'b a')).toBe('#!/usr/bin/env python\n# The party.\nb = [2]\na = [1]\n');
    expect(to('\ufeffimport os\n\na = [1]\nb = [2]\n', 'b a')).toBe('\ufeffimport os\n\nb = [2]\na = [1]\n');
  });
  it('keeps what a collection is made from above it', () => {
    expect(to('a = [1]\nb = [a, 2]\n', 'b a')).toEqual({ first: 'a', then: 'b' });
    expect(to('const a = [1];\nconst b = [a, 3];\nconst c = [2];\n', 'c b a', 'js')).toMatchObject({ first: 'a', then: 'b' });
    expect(to("a = [1]\nb = ['a']  # a\n", 'b a')).toBe("b = ['a']  # a\na = [1]\n");
    expect(to('a = [1]\nn = 5\nb = [n, 2]\nc = [3]\n', 'b a c')).toBe('n = 5\nb = [n, 2]\na = [1]\nc = [3]\n');
  });
  it('does not pass other code that uses it', () => {
    expect(to('a = [1]\nprint(a)\nb = [2]\nc = [3]\n', 'b c a')).toEqual({ word: 'a' });
    // The other of the two can go instead.
    expect(to('a = [1]\nprint(a)\nb = [2]\n', 'b a')).toBe('b = [2]\na = [1]\nprint(a)\n');
    expect(to('def f():\n    return b\n\na = [1]\nb = [2]\n', 'b a')).toBe('def f():\n    return b\n\nb = [2]\na = [1]\n');
    expect(to('a = [1]; b = [2]\nc = [3]\n', 'c a b')).not.toHaveProperty('first');
  });
  it('is the order of the cards, in every kind of file', () => {
    const first = (d: Data) => after(d, x => void x.vars.unshift(x.vars.pop()!));
    expect(first(doc('{\n  "a": [1],\n  "b": [2]\n}\n', 'a.json')).text).toBe('{\n  "b": [2],\n  "a": [1]\n}\n');
    const d = doc('a = [1]\nb = [2]\n'), e = first(d);
    expect(e.vars.map(v => v.id)).toEqual([d.vars[1]!.id, d.vars[0]!.id]);
    expect(() => first(doc('a = [1]\nb = [a]\n'))).toThrow(/no place/);
  });
});

describe('a Data Document', () => {
  it('keeps who an Item is when the text is typed in', () => {
    const d = doc('a = [1, 2, 3]\nb = {"x": [1]}\n');
    const e = after(d, x => (x.text = 'a = [3, 1, 2, 9]\nb = {"y": 0, "x": [1]}\n'));
    const ids = (x: Data, i: number) => x.vars[i]!.items.map(it => it.id);
    expect(ids(e, 0).slice(0, 3)).toEqual([ids(d, 0)[2], ids(d, 0)[0], ids(d, 0)[1]]);
    expect(ids(d, 0)).not.toContain(ids(e, 0)[3]);
    expect(ids(e, 1)[1]).toBe(ids(d, 1)[0]);
    const other = after(d, x => (x.text = x.text.replace('2', '20')));
    expect(ids(other, 0)).toEqual(ids(d, 0));
  });
  it('reads data from before its file was code', () => {
    const old = { vars: [{ id: 'v', name: 'party', kind: 'list', area: 'a', items: [{ id: 'i', v: 1 }] }], pins: [], schemas: { 'a|b': { bind: { nodes: 'a', connections: 'b' } } } };
    const d = settle(old as unknown as Json, { name: 'Basics' }) as unknown as Data;
    expect(d).toEqual({ text: 'party = [1]\n', lang: 'py', vars: [{ id: 'v', name: 'party', kind: 'list', items: [{ id: 'i', v: 1 }] }], pins: [], beside: { schemas: old.schemas } });
  });
  it('becomes another language with another ending, unless there is more in it', () => {
    const d = doc("a = {1: 'x'}\n");
    expect((settle(d as unknown as Json, { was: d as unknown as Json, name: 'a.json' }) as unknown as Data).text).toBe('{\n  "a": { "1": "x" }\n}\n');
    const program = doc("# mine\na = [1]\n");
    const renamed = settle(program as unknown as Json, { was: program as unknown as Json, name: 'a.js' }) as unknown as Data;
    expect([renamed.text, renamed.lang, renamed.vars]).toEqual([program.text, 'js', []]);
    expect(translated(program, 'js').lost).toEqual(['comments and other code']);
  });
  it('gives Graph settings the new names', () => {
    const d = { ...doc('{"my nodes": [{"id": 1}], "e": []}', 'a.json'), beside: { schemas: { 'my nodes|e': { bind: { nodes: 'my nodes', connections: 'e' } } } } };
    expect(translated(d, 'py').data.beside!.schemas).toEqual({ 'my_nodes|e': { bind: { nodes: 'my_nodes', connections: 'e' } } });
  });
  it('knows where things stand in the text', () => {
    const d = doc('a = [1, [22]]\n');
    const at = (id: string) => (p => p && d.text.slice(p.from, p.to))(placeOf(d, id));
    expect(at(d.vars[0]!.id)).toBe('a = [1, [22]]');
    expect(at((d.vars[0]!.items[1]!.v as Coll).items[0]!.id)).toBe('22');
  });
  it('knows what stands at a place in the text', () => {
    const d = doc("# notes\na = [1, [22]]\n\nb = {'k': 5}\n"), a = d.vars[0]!;
    const at = (s: string) => itemAt(d, d.text.indexOf(s) + 1);
    expect([at('a = '), at('1,'), at('22'), at("'k'"), at('notes')]).toEqual([a.id, a.items[0]!.id, (a.items[1]!.v as Coll).items[0]!.id, d.vars[1]!.items[0]!.id, undefined]);
  });
  it('reads one typed value', () => {
    expect(canon(readValue("{'hp': (1, 2)}", 'py'))).toBe('dict("hp":tuple(1,2))');
    expect([readValue('x + 1', 'py'), readValue('[a]', 'py'), readValue('[1', 'py')]).toEqual([undefined, undefined, undefined]);
  });
  it('is quick with a large file', () => {
    const d = doc(`rows = [\n${Array.from({ length: 4000 }, (_, i) => `    {'id': ${i}, 'name': 'n${i}'},\n`).join('')}]\n`);
    const t = performance.now();
    after(d, x => ((x.vars[0]!.items[2000]!.v as Coll).items[1]!.v = 'x'));
    expect(performance.now() - t).toBeLessThan(1500);
    expect(rewrite(d.text, d.vars, d.vars, 'py')).toBe(d.text);
  });
});
