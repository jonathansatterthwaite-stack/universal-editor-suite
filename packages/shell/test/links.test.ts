import { describe, expect, it } from 'vitest';
import { linkTarget } from '../src/links';

describe('where a link goes', () => {
  it('opens web, mail and phone addresses outside the app', () => {
    expect(linkTarget(' https://example.com/a?b=c#d ')).toEqual({ address: 'https://example.com/a?b=c#d' });
    expect(linkTarget('mailto:someone@example.com', 'notes')).toEqual({ address: 'mailto:someone@example.com' });
    expect(linkTarget('tel:+4712345678')).toEqual({ address: 'tel:+4712345678' });
    expect(linkTarget('//example.com/a')).toEqual({ address: 'https://example.com/a' });
  });

  it('finds a file from the folder of the Document, and never outside the Project', () => {
    expect(linkTarget('plan.txt')).toEqual({ file: 'plan.txt' });
    expect(linkTarget('My%20plan.txt#later', 'notes/2026 #1')).toEqual({ file: 'notes/2026 #1/My plan.txt' });
    expect(linkTarget('../art/Moon.scene.json', 'notes')).toEqual({ file: 'art/Moon.scene.json' });
    expect(linkTarget('/plan.txt', 'notes')).toEqual({ file: 'plan.txt' });
    expect(linkTarget('../../../secret.txt', 'notes')).toEqual({ file: 'secret.txt' });
  });

  it('opens nothing else', () => {
    for (const no of ['javascript:alert(1)', ' java\nscript:alert(1)', 'data:text/html,x', 'file:///C:/x.exe', 'C:\\x.exe', 'ms-settings:', 'blob:https://example.com/1', '#part', '', 'http://', '%zz'])
      expect(linkTarget(no), no).toBeUndefined();
  });
});
