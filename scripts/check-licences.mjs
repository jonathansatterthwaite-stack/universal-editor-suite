// Checks that every dependency that goes into the app has a licence that does not bind it (docs/SUITE.md §6, §7).
// That is every npm package that is not only a development tool (package-lock.json), and every Rust crate
// the desktop app could build with on any system (cargo metadata). Run: npm run licences. CI runs it on every push.
// Pass --no-rust to skip the crates, for example where Rust is not installed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Licences that never bind the app: permissive ones, and MPL-2.0, whose copyleft stays inside the library's own files. */
export const ALLOWED = new Set([
  'MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Zlib',
  'MPL-2.0', 'Unicode-3.0', 'Unicode-DFS-2016', 'CC0-1.0', 'Unlicense', 'BSL-1.0', 'PSF-2.0',
]);

/**
 * Whether an SPDX licence expression lets us use the package: with OR any one choice is enough, with AND every part
 * must be allowed, and `X WITH exception` is allowed when X is (an exception only gives more rights).
 * Old Rust crates write `MIT/Apache-2.0`, which means OR. An empty or unknown licence is not allowed.
 */
export function allowed(expr, ok = ALLOWED) {
  const tokens = String(expr ?? '').replace(/\s*\/\s*/g, ' OR ').match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const or = () => { let v = and(); while (peek() === 'OR') { i++; v = and() || v; } return v; };
  const and = () => { let v = term(); while (peek() === 'AND') { i++; v = term() && v; } return v; };
  const term = () => {
    const t = tokens[i++];
    if (t === '(') { const v = or(); if (tokens[i++] !== ')') throw new Error(`unbalanced ( in "${expr}"`); return v; }
    if (t === undefined || t === ')' || t === 'AND' || t === 'OR' || t === 'WITH') throw new Error(`unexpected "${t ?? 'end'}" in "${expr}"`);
    if (peek() === 'WITH') i += 2;
    return ok.has(t.replace(/\+$/, ''));
  };
  if (!tokens.length) return false;
  try { const v = or(); return i === tokens.length && v; } catch { return false; }
}

/** The npm packages the app ships with: { name, version, licence } for each, from a lockfile (version 2 or 3). */
export function npmPackages(lock) {
  return Object.entries(lock.packages ?? {})
    .filter(([path, p]) => path.includes('node_modules/') && !p.dev && !p.link)
    .map(([path, p]) => ({ name: path.slice(path.lastIndexOf('node_modules/') + 13), version: p.version, licence: p.license }));
}

/** The Rust crates from crates.io or git, for every target system, from `cargo metadata` output. Our own crate is left out. */
export function rustCrates(meta) {
  return meta.packages.filter(p => p.source).map(p => ({ name: p.name, version: p.version, licence: p.license }));
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const sets = [['npm', npmPackages(JSON.parse(readFileSync(`${root}package-lock.json`, 'utf8')))]];
  if (!process.argv.includes('--no-rust')) {
    const out = execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--manifest-path', `${root}apps/desktop/src-tauri/Cargo.toml`], { encoding: 'utf8', maxBuffer: 256 << 20 });
    sets.push(['Rust', rustCrates(JSON.parse(out))]);
  }
  let bad = 0;
  for (const [kind, list] of sets) {
    const refused = list.filter(p => !allowed(p.licence));
    bad += refused.length;
    console.log(`${kind}: ${list.length} packages, ${refused.length} refused`);
    for (const p of refused) console.log(`  ${p.name} ${p.version}: ${p.licence || '(no licence given)'}`);
  }
  if (bad) {
    console.log(`\nAllowed: ${[...ALLOWED].join(', ')}. Replace these packages, or if a licence is fine, add it to ALLOWED in scripts/check-licences.mjs.`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
