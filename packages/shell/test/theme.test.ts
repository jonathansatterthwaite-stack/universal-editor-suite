import { describe, expect, it } from 'vitest';
import { THEMES, TOKENS, readThemeFile, readThemeState, resolveTheme, themeFile } from '../src/theme';

describe('themes', () => {
  it('every theme that comes with the app sets every token', () => {
    for (const t of Object.values(THEMES)) expect(Object.keys(t.tokens).sort()).toEqual(TOKENS.map(x => x.key).sort());
  });

  it('puts the user’s colours over the theme they picked', () => {
    const r = resolveTheme({ base: 'light', tokens: { '--accent': '#ff0000' } });
    expect(r.scheme).toBe('light');
    expect(r.tokens['--accent']).toBe('#ff0000');
    expect(r.tokens['--text']).toBe(THEMES.light!.tokens['--text']);
  });

  it('reads theme.json, keeping only known tokens with colour values', () => {
    expect(readThemeState({ version: 1, base: 'light', tokens: { '--accent': '#123456', '--evil': 'red', '--text': 'red; } body { display: none', '--shadow': 'url(x)' } })).toEqual({
      base: 'light',
      tokens: { '--accent': '#123456' },
    });
    expect(readThemeState({ version: 1, base: 'neon', tokens: {} }).base).toBe('dark');
    expect(readThemeState('unreadable')).toEqual({ base: 'dark', tokens: {} });
  });

  it('writes every colour to a theme file, and reads back only what differs from its base', () => {
    const file = themeFile({ base: 'dark', tokens: { '--accent': '#e05a9a' } }, 'Pink');
    expect(Object.keys(file.tokens)).toHaveLength(TOKENS.length);
    expect(readThemeFile(JSON.stringify(file))).toEqual({ base: 'dark', name: 'Pink', tokens: { '--accent': '#e05a9a' } });
  });

  it('says why a file is not a theme', () => {
    expect(readThemeFile('{')).toMatch(/not JSON/);
    expect(readThemeFile('{"format":"chimerikal.workspace"}')).toMatch(/not a theme/);
    expect(readThemeFile('{"format":"chimerikal.theme","version":1,"tokens":{}}')).toMatch(/no colours/);
  });
});
