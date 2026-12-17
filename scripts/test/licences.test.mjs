import { describe, expect, it } from 'vitest';
import { allowed, npmPackages, rustCrates } from '../check-licences.mjs';

describe('allowed', () => {
  it('takes single licences on the list', () => {
    expect(allowed('MIT')).toBe(true);
    expect(allowed('MPL-2.0')).toBe(true);
    expect(allowed('GPL-3.0-only')).toBe(false);
  });
  it('needs one choice of an OR, and every part of an AND', () => {
    expect(allowed('MIT OR Apache-2.0 OR LGPL-2.1-or-later')).toBe(true);
    expect(allowed('GPL-2.0 OR LGPL-3.0')).toBe(false);
    expect(allowed('BSD-3-Clause AND MIT')).toBe(true);
    expect(allowed('MIT AND GPL-3.0')).toBe(false);
  });
  it('binds AND tighter than OR, and follows brackets', () => {
    expect(allowed('GPL-3.0 OR MIT AND Zlib')).toBe(true);
    expect(allowed('(MIT OR Apache-2.0) AND Unicode-3.0')).toBe(true);
    expect(allowed('(MIT OR Apache-2.0) AND GPL-3.0')).toBe(false);
  });
  it('reads exceptions, + and the old Rust slash', () => {
    expect(allowed('Apache-2.0 WITH LLVM-exception OR GPL-3.0')).toBe(true);
    expect(allowed('GPL-2.0 WITH Classpath-exception-2.0')).toBe(false);
    expect(allowed('MPL-2.0+')).toBe(true);
    expect(allowed('MIT/Apache-2.0')).toBe(true);
    expect(allowed('Apache-2.0 / MIT')).toBe(true);
  });
  it('refuses missing and malformed licences', () => {
    for (const e of [undefined, '', 'SEE LICENSE IN LICENSE.txt', '(MIT', 'MIT OR', 'MIT)']) expect(allowed(e)).toBe(false);
  });
});

describe('package lists', () => {
  it('leaves out development tools and workspace links', () => {
    const lock = { packages: {
      '': { name: 'app' },
      'node_modules/solid-js': { version: '2.0.5', license: 'MIT' },
      'node_modules/vite': { version: '8.0.0', license: 'MIT', dev: true },
      'node_modules/@app/core': { link: true },
      'node_modules/a/node_modules/@scope/b': { version: '1.0.0', license: 'ISC' },
    } };
    expect(npmPackages(lock).map(p => p.name)).toEqual(['solid-js', '@scope/b']);
  });
  it('leaves out our own crates', () => {
    const meta = { packages: [{ name: 'app', version: '0.1.0', license: '', source: null }, { name: 'serde', version: '1.0.0', license: 'MIT OR Apache-2.0', source: 'registry+https://github.com/rust-lang/crates.io-index' }] };
    expect(rustCrates(meta)).toEqual([{ name: 'serde', version: '1.0.0', licence: 'MIT OR Apache-2.0' }]);
  });
});
