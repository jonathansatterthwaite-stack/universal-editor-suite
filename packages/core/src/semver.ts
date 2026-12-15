/**
 * Versions and version ranges, enough to check a manifest's `apiVersion` against the host's Plugin API
 * (docs/PLAN.md §6.3). A range is one or more comparators, all of which must hold: `1.2.3`, `^1.2.3`, `~1.2.3`,
 * `>=1.2.3`, `>1.2.3`, `<=1.2.3`, `<1.2.3`, or `*`.
 */
export type Version = [number, number, number];

export function parseVersion(v: string): Version | undefined {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+][\w.-]*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

const cmp = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Whether `range` is written correctly. */
export function validRange(range: string): boolean {
  return range.trim().split(/\s+/).every(c => c === '*' || !!parseVersion(c.replace(/^(\^|~|>=|<=|>|<|=)/, '')));
}

export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (!v || !validRange(range)) return false;
  return range.trim().split(/\s+/).every(c => {
    if (c === '*') return true;
    const op = /^(\^|~|>=|<=|>|<|=)?/.exec(c)![0];
    const r = parseVersion(c.slice(op.length))!;
    const d = cmp(v, r);
    switch (op) {
      case '>=': return d >= 0;
      case '<=': return d <= 0;
      case '>': return d > 0;
      case '<': return d < 0;
      case '~': return d >= 0 && v[0] === r[0] && v[1] === r[1];
      // Before 1.0, a minor version may break things: ^0.8.0 means 0.8.x, and ^0.0.3 means 0.0.3 only.
      case '^': return d >= 0 && v[0] === r[0] && (r[0] > 0 || (v[1] === r[1] && (r[1] > 0 || v[2] === r[2])));
      default: return d === 0;
    }
  });
}
