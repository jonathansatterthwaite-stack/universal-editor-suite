import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  type Layout, type LayoutError, areaAt, createLayout, deserialize, dividers, isError, joinAreas, joinablePairs,
  maximizeArea, moveEdge, rectOf, resolveWindowResize, restoreLayout, serialize, setEditorState, sharedSide,
  splitArea, swapAreas, switchEditor, toPixels, toggleMaximize, validate,
} from '../src';

const ok = (r: Layout | LayoutError): Layout => {
  if (isError(r)) throw r;
  return r;
};
const rects = (l: Layout) => Object.fromEntries(Object.values(l.areas).map(a => [a.id, rectOf(l, a)]));
const expectValid = (l: Layout) => expect(validate(l)).toEqual([]);

/** a1 left half | a2 right half, right half split into a2 top / a3 bottom: a T-junction on the middle line. */
function tee(): Layout {
  let l = createLayout({ type: 'text' });
  l = ok(splitArea(l, 'a1', 'vertical', 0.5));
  return ok(splitArea(l, 'a2', 'horizontal', 0.5));
}

describe('split and join', () => {
  it('splits into two Areas that copy the editor, with a new instance key', () => {
    const l = ok(splitArea(createLayout({ type: 'text', state: { n: 1 } }), 'a1', 'vertical', 0.25));
    expectValid(l);
    expect(rects(l)).toEqual({ a1: { x0: 0, y0: 0, x1: 0.25, y1: 1 }, a2: { x0: 0.25, y0: 0, x1: 1, y1: 1 } });
    expect(l.areas.a2!.editor).toEqual({ type: 'text', state: { n: 1 }, key: 'e2' });
  });

  it("puts the new Area on the 'start' side when asked", () => {
    const l = ok(splitArea(createLayout({ type: 'text' }), 'a1', 'horizontal', 0.25, { side: 'start' }));
    expect(rects(l).a2).toEqual({ x0: 0, y0: 0, x1: 1, y1: 0.25 });
  });

  it('refuses a split that leaves a part below the minimum', () => {
    const r = splitArea(createLayout({ type: 'text' }), 'a1', 'vertical', 0.05, { min: { w: 0.1, h: 0.1 } });
    expect(isError(r) && r.code).toBe('too-small');
  });

  it('reuses the vert already on an edge, so lines stay connected', () => {
    let l = tee();
    l = ok(splitArea(l, 'a1', 'horizontal', 0.5)); // left half split at the same height
    expectValid(l);
    expect(Object.keys(l.verts)).toHaveLength(9); // a 2×2 grid
    expect(dividers(l).filter(d => d.orient === 'horizontal')).toHaveLength(1);
  });

  it('joins only Areas that share a full edge', () => {
    const l = tee();
    expect(sharedSide(l, 'a2', 'a3')).toBe('bottom');
    expect(sharedSide(l, 'a1', 'a2')).toBeNull();
    const bad = joinAreas(l, 'a1', 'a2');
    expect(isError(bad) && bad.code).toBe('not-adjacent');
    const j = ok(joinAreas(l, 'a3', 'a2'));
    expectValid(j);
    expect(rects(j).a3).toEqual({ x0: 0.5, y0: 0, x1: 1, y1: 1 });
    expect(Object.keys(j.verts)).toHaveLength(6);
  });

  it('split then join gives back the same geometry', () => {
    const l = tee();
    const s = ok(splitArea(l, 'a3', 'vertical', 0.3));
    const j = ok(joinAreas(s, 'a3', 'a4'));
    expect(rects(j)).toEqual(rects(l));
    expect(Object.keys(j.verts).sort()).toEqual(Object.keys(l.verts).sort());
  });
});

describe('moveEdge', () => {
  it('moves every connected, collinear side together', () => {
    let l = tee();
    l = ok(splitArea(l, 'a1', 'horizontal', 0.5)); // 2×2 grid: the vertical line has two sides on each side
    const vline = dividers(l).find(d => d.orient === 'vertical')!;
    const m = ok(moveEdge(l, vline.edge, 0.2));
    expectValid(m);
    for (const a of Object.values(m.areas)) {
      const r = rectOf(m, a);
      expect([r.x0, r.x1]).toSatisfy((xs: number[]) => xs.includes(0.7));
    }
  });

  it('moves a T-junction line as one', () => {
    const l = tee();
    const v = dividers(l).find(d => d.orient === 'vertical')!;
    const m = ok(moveEdge(l, v.edge, -0.1));
    expect(rects(m).a1!.x1).toBeCloseTo(0.4);
    expect(rects(m).a2!.x0).toBeCloseTo(0.4);
    expect(rects(m).a3!.x0).toBeCloseTo(0.4);
  });

  it('clamps so no Area goes below the minimum', () => {
    const l = tee();
    const v = dividers(l).find(d => d.orient === 'vertical')!;
    const m = ok(moveEdge(l, v.edge, 0.9, { min: { w: 0.1, h: 0.1 } }));
    expect(rects(m).a2!.x0).toBeCloseTo(0.9);
  });

  it('refuses the window border', () => {
    const l = createLayout({ type: 'text' });
    const r = moveEdge(l, { a: 'v3', b: 'v4' }, -0.1);
    expect(isError(r) && r.code).toBe('border');
  });

  it('merges verts that meet, so the two lines become one', () => {
    let l = createLayout({ type: 'text' });
    l = ok(splitArea(l, 'a1', 'horizontal', 0.5)); // a1 top, a2 bottom
    l = ok(splitArea(l, 'a1', 'vertical', 0.3)); // top split at 0.3
    l = ok(splitArea(l, 'a2', 'vertical', 0.6)); // bottom split at 0.6
    expect(dividers(l).filter(d => d.orient === 'vertical')).toHaveLength(2);
    const top = dividers(l).find(d => d.orient === 'vertical' && Math.abs(d.pos - 0.3) < 1e-9)!;
    const m = ok(moveEdge(l, top.edge, 0.3));
    expectValid(m);
    expect(dividers(m).filter(d => d.orient === 'vertical')).toHaveLength(1);
  });
});

describe('swap, maximize, editors', () => {
  it('swaps editors and keeps the geometry', () => {
    let l = tee();
    l = ok(switchEditor(l, 'a3', 'info'));
    const s = ok(swapAreas(l, 'a1', 'a3'));
    expect(rects(s)).toEqual(rects(l));
    expect(s.areas.a1!.editor).toEqual(l.areas.a3!.editor);
    expect(s.areas.a3!.editor).toEqual(l.areas.a1!.editor);
  });

  it('maximizes and restores, keeping the editor state changed while maximized', () => {
    const l = tee();
    const m = ok(maximizeArea(l, 'a2'));
    expectValid(m);
    expect(Object.keys(m.areas)).toEqual(['a2']);
    expect(rects(m).a2).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(isError(splitArea(m, 'a2', 'vertical', 0.5))).toBe(true);
    const changed = ok(setEditorState(m, 'a2', { scroll: 40 }));
    const r = ok(restoreLayout(changed));
    expect(rects(r)).toEqual(rects(l));
    expect(r.areas.a2!.editor.state).toEqual({ scroll: 40 });
    expect(r.areas.a2!.editor.key).toBe(l.areas.a2!.editor.key);
  });

  it('remembers each editor type’s state when switching', () => {
    let l = ok(setEditorState(createLayout({ type: 'text' }), 'a1', 'hello'));
    l = ok(switchEditor(l, 'a1', 'info'));
    expect(l.areas.a1!.editor.state).toBeNull();
    l = ok(switchEditor(l, 'a1', 'text'));
    expect(l.areas.a1!.editor.state).toBe('hello');
    expect(Object.keys(l.areas.a1!.editorHistory)).toEqual(['info']);
  });
});

describe('pixels and window resize', () => {
  it('rounds shared verts to the same pixel', () => {
    const l = ok(splitArea(createLayout({ type: 't' }), 'a1', 'vertical', 1 / 3));
    const px = toPixels(l, { w: 1001, h: 500 });
    expect(px.a1!.x + px.a1!.w).toBe(px.a2!.x);
    expect(px.a2!.x + px.a2!.w).toBe(1001);
  });

  it('pushes lines so small Areas keep their minimum size', () => {
    let l = createLayout({ type: 't' });
    l = ok(splitArea(l, 'a1', 'vertical', 0.9)); // a2 is 10% wide
    const r = resolveWindowResize(l, { w: 200, h: 200 }, { w: 50, h: 20 });
    expectValid(r);
    expect(toPixels(r, { w: 200, h: 200 }).a2!.w).toBeGreaterThanOrEqual(50);
  });

  it('shares the space equally when the window is too small for everyone', () => {
    let l = createLayout({ type: 't' });
    l = ok(splitArea(l, 'a1', 'vertical', 0.5));
    l = ok(splitArea(l, 'a2', 'vertical', 0.9));
    const r = resolveWindowResize(l, { w: 90, h: 100 }, { w: 50, h: 20 });
    expectValid(r);
    for (const a of Object.values(r.areas)) {
      const x = rectOf(r, a);
      expect(x.x1 - x.x0).toBeGreaterThanOrEqual(1 / 3 - 1e-9);
    }
  });

  it('honours each Area’s own minimum, and scales them all down when they cannot fit', () => {
    let l = createLayout({ type: 't' });
    l = ok(splitArea(l, 'a1', 'vertical', 0.5));
    l = ok(switchEditor(l, 'a2', 'wide'));
    const min = (a: { editor: { type: string } }) => ({ w: a.editor.type === 'wide' ? 300 : 50, h: 20 });
    const r = resolveWindowResize(l, { w: 400, h: 100 }, min);
    expect(toPixels(r, { w: 400, h: 100 }).a2!.w).toBeGreaterThanOrEqual(300);
    const tight = resolveWindowResize(l, { w: 175, h: 100 }, min); // needs 350: everything at half its minimum
    const px = toPixels(tight, { w: 175, h: 100 });
    expect(px.a1!.w).toBeGreaterThanOrEqual(25);
    expect(px.a2!.w).toBeGreaterThanOrEqual(149);
  });

  it('finds the Area under a point', () => {
    expect(areaAt(tee(), 0.75, 0.9)).toBe('a3');
  });
});

describe('serialization', () => {
  it('round-trips', () => {
    const l = ok(maximizeArea(tee(), 'a3'));
    expect(deserialize(serialize(l))).toEqual(l);
  });

  it('rejects broken and newer layouts', () => {
    expect(isError(deserialize('{'))).toBe(true);
    expect(isError(deserialize(JSON.stringify({ ...tee(), version: 99 })))).toBe(true);
    const broken = tee();
    broken.verts.v5!.x = 0.7;
    expect(isError(deserialize(serialize(broken)))).toBe(true);
  });
});

// ---- Property tests: random operation sequences keep every invariant ----

type Op =
  | { k: 'split'; i: number; dir: 'vertical' | 'horizontal'; f: number; start: boolean }
  | { k: 'join'; i: number; flip: boolean }
  | { k: 'move'; i: number; d: number }
  | { k: 'swap'; i: number; j: number }
  | { k: 'max'; i: number }
  | { k: 'resize'; w: number; h: number }
  | { k: 'editor'; i: number; t: string };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ k: fc.constant('split' as const), i: fc.nat(), dir: fc.constantFrom('vertical' as const, 'horizontal' as const), f: fc.double({ min: 0.02, max: 0.98, noNaN: true }), start: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('join' as const), i: fc.nat(), flip: fc.boolean() }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant('move' as const), i: fc.nat(), d: fc.double({ min: -0.6, max: 0.6, noNaN: true }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('swap' as const), i: fc.nat(), j: fc.nat() }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('max' as const), i: fc.nat() }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('resize' as const), w: fc.integer({ min: 60, max: 3000 }), h: fc.integer({ min: 60, max: 2000 }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('editor' as const), i: fc.nat(), t: fc.constantFrom('text', 'info', 'canvas') }) },
);

const MIN = { w: 0.01, h: 0.01 };

function apply(l: Layout, op: Op): Layout {
  const ids = Object.keys(l.areas);
  const pick = (i: number) => ids[i % ids.length]!;
  let r: Layout | LayoutError = l;
  switch (op.k) {
    case 'split': r = splitArea(l, pick(op.i), op.dir, op.f, { side: op.start ? 'start' : 'end', min: MIN }); break;
    case 'join': {
      const pairs = joinablePairs(l);
      if (pairs.length && !l.maximized) {
        const [a, b] = pairs[op.i % pairs.length]!;
        r = op.flip ? joinAreas(l, b, a) : joinAreas(l, a, b);
        if (isError(r)) throw r; // listed pairs must always join
      }
      break;
    }
    case 'move': {
      const ds = dividers(l);
      if (ds.length && !l.maximized) r = moveEdge(l, ds[op.i % ds.length]!.edge, op.d, { min: MIN });
      break;
    }
    case 'swap': r = swapAreas(l, pick(op.i), pick(op.j)); break;
    case 'max': r = toggleMaximize(l, pick(op.i)); break;
    case 'resize': r = resolveWindowResize(l, { w: op.w, h: op.h }, { w: 20, h: 20 }); break;
    case 'editor': r = switchEditor(l, pick(op.i), op.t); break;
  }
  return isError(r) ? l : r;
}

const stats = { max: 0, ops: {} as Record<string, number> };

describe('properties', () => {
  it('every random sequence of operations keeps the layout valid and serializable', () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 10, maxLength: 80, size: 'max' }), ops => {
        let l = createLayout({ type: 'text' });
        for (const op of ops) {
          const prev = l, before = serialize(prev);
          l = apply(prev, op);
          expect(serialize(prev)).toBe(before); // operations never mutate their input
          stats.max = Math.max(stats.max, Object.keys(l.areas).length);
          stats.ops[op.k] = (stats.ops[op.k] ?? 0) + (l !== prev ? 1 : 0);
          const problems = validate(l);
          if (problems.length) throw new Error(`${op.k}: ${problems.join(' ')}`);
          expect(deserialize(serialize(l))).toEqual(l);
        }
      }),
      { numRuns: 2000 },
    );
    // The generator must actually reach busy layouts and apply every kind of operation.
    expect(stats.max).toBeGreaterThanOrEqual(12);
    for (const k of ['split', 'join', 'move', 'swap', 'max', 'resize', 'editor']) expect(stats.ops[k] ?? 0).toBeGreaterThan(50);
    console.log('property run:', JSON.stringify(stats));
  });

  it('moveEdge never takes an Area below the minimum it started above', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 25 }), fc.nat(), fc.double({ min: -1, max: 1, noNaN: true }), (ops, i, d) => {
        let l = createLayout({ type: 'text' });
        for (const op of ops) l = apply(l, op);
        if (l.maximized) l = ok(restoreLayout(l));
        const ds = dividers(l);
        if (!ds.length) return;
        const m = ok(moveEdge(l, ds[i % ds.length]!.edge, d, { min: MIN }));
        for (const a of Object.values(m.areas)) {
          const before = l.areas[a.id] && rectOf(l, l.areas[a.id]!);
          const r = rectOf(m, a);
          if (before && before.x1 - before.x0 >= MIN.w) expect(r.x1 - r.x0).toBeGreaterThanOrEqual(MIN.w - 1e-9);
          if (before && before.y1 - before.y0 >= MIN.h) expect(r.y1 - r.y0).toBeGreaterThanOrEqual(MIN.h - 1e-9);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('resolveWindowResize gives every Area its minimum when the window has room', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 25 }), fc.integer({ min: 300, max: 3000 }), fc.integer({ min: 300, max: 2000 }), (ops, w, h) => {
        let l = createLayout({ type: 'text' });
        for (const op of ops) l = apply(l, op);
        const r = resolveWindowResize(l, { w, h }, { w: 10, h: 10 });
        expect(validate(r)).toEqual([]);
        for (const a of Object.values(r.areas)) {
          const x = rectOf(r, a);
          // Either the minimum, or an equal share of the longest chain when the window is too small for it.
          expect((x.x1 - x.x0) * w).toBeGreaterThanOrEqual(Math.min(10, w / Object.keys(r.areas).length) - 1e-6);
          expect((x.y1 - x.y0) * h).toBeGreaterThanOrEqual(Math.min(10, h / Object.keys(r.areas).length) - 1e-6);
        }
      }),
      { numRuns: 500 },
    );
  });
});
