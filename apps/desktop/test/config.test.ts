import { expect, it } from 'vitest';
import config from '../src-tauri/tauri.conf.json';

// None of this shows in `npm run dev` or in a browser: only a built desktop app has this policy.
it('the desktop app’s security policy lets the app draw itself', () => {
  const { csp, dangerousDisableAssetCspModification: own } = config.app.security;
  const rule = (name: string) => csp.split(';').map(s => s.trim().split(' ')).find(([n]) => n === name)?.slice(1) ?? [];
  // Editors add their own style sheets. Tauri would put a nonce in this rule, and then 'unsafe-inline' is ignored.
  expect(rule('style-src')).toContain("'unsafe-inline'");
  expect(own).toEqual(['style-src']);
  // Pictures of a Document are shown from blob: addresses, and none come from the web.
  expect(rule('img-src')).toEqual(["'self'", 'data:', 'blob:']);
  // Code stays strict.
  expect(rule('script-src')).toEqual(["'self'", 'blob:']);
});
