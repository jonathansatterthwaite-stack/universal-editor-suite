import { describe, expect, it } from 'vitest';
import { paperOf, printable } from '../src/print';

const o = { name: 'A <b>', html: true, paper: 'A4', numbers: true } as const;

describe('a page to print', () => {
  it('gets the paper and the page numbers before its own rules, which win', () => {
    const page = printable('<!doctype html>\n<html><HEAD lang="en"><style>@page { size: 10cm; }</style></HEAD><body>x</body></html>', o);
    expect(page).toMatch(/<HEAD lang="en"><style>@page \{ size: A4; margin: 20mm; @bottom-center \{ content: counter\(page\);/);
    expect(page.indexOf('size: A4')).toBeLessThan(page.indexOf('size: 10cm'));
    expect(printable('<head></head>', { ...o, numbers: false, paper: 'letter' })).toMatch(/^<head><style>@page \{ size: letter; margin: 20mm; \}/);
    // A header is no head, and a page may have neither.
    expect(printable('<header>x</header>', o)).toMatch(/^<style>@page/);
  });

  it('is made of text that is not HTML', () => {
    const page = printable('a < b & </pre><script>x</script>', { ...o, html: false });
    expect(page).toContain('<title>A &lt;b&gt;</title>');
    expect(page).toContain('<pre>a &lt; b &amp; &lt;/pre&gt;&lt;script&gt;x&lt;/script&gt;</pre>');
    expect(page).toContain('<head><style>@page { size: A4;');
  });

  it('is on the paper of the region', () => {
    expect(['en-US', 'es-MX', 'fr-CA', 'en-GB', 'de', 'zh-Hant-TW', 'en-Latn-US', ''].map(paperOf)).toEqual(['letter', 'letter', 'letter', 'A4', 'A4', 'A4', 'letter', 'A4']);
  });
});
