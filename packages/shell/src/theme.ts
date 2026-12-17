/**
 * Themes (docs/PLAN.md §7.4). Everything the shell and the editors draw takes its colours from design tokens, CSS
 * custom properties such as `--accent`. A theme is only values for those tokens: the app comes with Dark and Light,
 * and the user can change any colour in Preferences, which keeps what they changed on top of the theme they picked.
 * A theme file (`.theme.json`) is the same thing written out, so it can be shared and imported again.
 */

export const THEME_FORMAT = 'chimerikal.theme';
export const THEME_VERSION = 1;

export interface ThemeToken {
  /** The custom property, such as `--accent`. */
  key: string;
  label: string;
  group: string;
  /** `color`: a `#rrggbb` value with a colour picker. `text`: any CSS colour, such as `rgba(0, 0, 0, .45)`. */
  type: 'color' | 'text';
  hint: string;
}

/** Every token a theme may set, in the order Preferences shows them. */
export const TOKENS: ThemeToken[] = [
  { key: '--app-bg', label: 'Window', group: 'Surfaces', type: 'color', hint: 'Behind the Areas: the top bar, the Status bar and the gaps.' },
  { key: '--area-bg', label: 'Area', group: 'Surfaces', type: 'color', hint: 'The main region of an Area.' },
  { key: '--header-bg', label: 'Header', group: 'Surfaces', type: 'color', hint: 'Area headers and the active Workspace tab.' },
  { key: '--region-bg', label: 'Region', group: 'Surfaces', type: 'color', hint: 'Toolbars and other regions beside the main one.' },
  { key: '--panel-bg', label: 'Panel', group: 'Surfaces', type: 'color', hint: 'Panels in Properties and in editors.' },
  { key: '--menu-bg', label: 'Menu', group: 'Surfaces', type: 'color', hint: 'Menus and Command search.' },
  { key: '--tip-bg', label: 'Tooltip', group: 'Surfaces', type: 'color', hint: 'Tooltips and Notifications.' },
  { key: '--field-bg', label: 'Field', group: 'Controls', type: 'color', hint: 'Text, number and other value fields.' },
  { key: '--field-border', label: 'Field Outline', group: 'Controls', type: 'color', hint: 'The outline of a field.' },
  { key: '--button-bg', label: 'Button', group: 'Controls', type: 'color', hint: 'Buttons, such as the Editor type button.' },
  { key: '--button-hover', label: 'Button Hover', group: 'Controls', type: 'color', hint: 'A button under the pointer.' },
  { key: '--hover-bg', label: 'Hover', group: 'Controls', type: 'color', hint: 'Flat buttons and tabs under the pointer.' },
  { key: '--chip-bg', label: 'Tab', group: 'Controls', type: 'color', hint: 'Workspace tabs that are not shown, and the Project button.' },
  { key: '--border', label: 'Outline', group: 'Lines', type: 'color', hint: 'Outlines of menus and separators.' },
  { key: '--line', label: 'Divider', group: 'Lines', type: 'color', hint: 'Lines between regions of an Area.' },
  { key: '--tip-border', label: 'Tooltip Outline', group: 'Lines', type: 'color', hint: 'The outline of tooltips and Notifications.' },
  { key: '--text', label: 'Text', group: 'Text', type: 'color', hint: 'Most text.' },
  { key: '--text-dim', label: 'Dim Text', group: 'Text', type: 'color', hint: 'Labels and secondary text.' },
  { key: '--text-faint', label: 'Faint Text', group: 'Text', type: 'color', hint: 'Hints, shortcuts and what cannot be used now.' },
  { key: '--on-accent', label: 'Text on Accent', group: 'Text', type: 'color', hint: 'Text on the accent colour, such as a highlighted menu item.' },
  { key: '--accent', label: 'Accent', group: 'Accent and states', type: 'color', hint: 'Selection, focus and highlighted items. Its soft tint is made from it.' },
  { key: '--danger', label: 'Error', group: 'Accent and states', type: 'color', hint: 'Errors and things that cannot be done.' },
  { key: '--warn', label: 'Warning', group: 'Accent and states', type: 'color', hint: 'Warnings and unsaved changes.' },
  { key: '--ok', label: 'Success', group: 'Accent and states', type: 'color', hint: 'Things that worked.' },
  { key: '--shadow', label: 'Shadow', group: 'Accent and states', type: 'text', hint: 'The shadow under menus and tooltips: any CSS colour, usually see-through.' },
];
const KEYS = new Set(TOKENS.map(t => t.key));

export interface Theme {
  title: string;
  /** Native controls (scroll bars, check boxes) follow this. */
  scheme: 'dark' | 'light';
  tokens: Record<string, string>;
}

/** The themes that come with the app. Dark matches the values in shell.css, so the app looks right before it starts. */
export const THEMES: Record<string, Theme> = {
  dark: {
    title: 'Dark',
    scheme: 'dark',
    tokens: {
      '--app-bg': '#16181c', '--area-bg': '#24272d', '--header-bg': '#2e3239', '--region-bg': '#2a2d33', '--panel-bg': '#30343b',
      '--menu-bg': '#1e2126', '--tip-bg': '#1b1e22', '--field-bg': '#1c1f23', '--field-border': '#3a3f47', '--button-bg': '#3b4049',
      '--button-hover': '#454b55', '--hover-bg': '#2b2f36', '--chip-bg': '#1f2226', '--border': '#3a3f47', '--line': '#1f2226',
      '--tip-border': '#3a3f47', '--text': '#d5d8de', '--text-dim': '#8b919b', '--text-faint': '#626873', '--on-accent': '#ffffff',
      '--accent': '#4a8cff', '--danger': '#ff6b6b', '--warn': '#f0b43c', '--ok': '#5ccf8a', '--shadow': 'rgba(0, 0, 0, .45)',
    },
  },
  light: {
    title: 'Light',
    scheme: 'light',
    tokens: {
      '--app-bg': '#cfd3d9', '--area-bg': '#eef0f3', '--header-bg': '#e0e3e8', '--region-bg': '#e6e8ec', '--panel-bg': '#f8f9fa',
      '--menu-bg': '#fbfbfc', '--tip-bg': '#fbfbfc', '--field-bg': '#ffffff', '--field-border': '#b6bcc5', '--button-bg': '#d2d6dc',
      '--button-hover': '#c3c8d0', '--hover-bg': '#d9dce1', '--chip-bg': '#c3c8cf', '--border': '#b6bcc5', '--line': '#c9cdd3',
      '--tip-border': '#b6bcc5', '--text': '#1f2329', '--text-dim': '#535a64', '--text-faint': '#868c96', '--on-accent': '#ffffff',
      '--accent': '#2f6fe0', '--danger': '#d13f3f', '--warn': '#b9770e', '--ok': '#24985a', '--shadow': 'rgba(20, 24, 30, .2)',
    },
  },
};

/** What the user has: a theme to start from and the colours they changed on top of it. Saved as `theme.json`. */
export interface ThemeState {
  base: string;
  /** Set when it came from a theme file: the name it had. */
  name?: string;
  tokens: Record<string, string>;
}

export const DEFAULT_THEME: ThemeState = { base: 'dark', tokens: {} };

/** A CSS colour that cannot break out of its declaration. */
const safeValue = (v: unknown): v is string => typeof v === 'string' && v.length < 100 && /^[#a-z0-9(),.%\s/-]+$/i.test(v) && !/url\(|;|[{}]/i.test(v);

/** Only known tokens with values that look like colours; the rest is dropped. */
function cleanTokens(t: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!t || typeof t !== 'object' || Array.isArray(t)) return out;
  for (const [k, v] of Object.entries(t)) if (KEYS.has(k) && safeValue(v)) out[k] = v.trim();
  return out;
}

/** Read `theme.json` (or nothing) of any known version. Anything unreadable is the default. */
export function readThemeState(raw: unknown): ThemeState {
  const r = raw as { version?: unknown; base?: unknown; name?: unknown; tokens?: unknown } | undefined;
  if (!r || typeof r !== 'object' || r.version !== THEME_VERSION) return { ...DEFAULT_THEME, tokens: {} };
  return {
    base: typeof r.base === 'string' && THEMES[r.base] ? r.base : 'dark',
    ...(typeof r.name === 'string' && r.name.trim() ? { name: r.name.trim().slice(0, 80) } : {}),
    tokens: cleanTokens(r.tokens),
  };
}

export const themeStateJSON = (s: ThemeState) => ({ version: THEME_VERSION, ...s });

/** Every token's value: the base theme's, then the user's. */
export function resolveTheme(s: ThemeState): { scheme: 'dark' | 'light'; tokens: Record<string, string> } {
  const base = THEMES[s.base] ?? THEMES.dark!;
  return { scheme: base.scheme, tokens: { ...base.tokens, ...s.tokens } };
}

/** A theme file: every token, so it looks the same wherever it is imported. */
export function themeFile(s: ThemeState, name: string) {
  return { format: THEME_FORMAT, version: THEME_VERSION, name, base: s.base, tokens: resolveTheme(s).tokens };
}

/** A theme file's state, or why it cannot be read. Tokens that are the same as its base theme's are left out. */
export function readThemeFile(text: string): ThemeState | string {
  let r: { format?: unknown; version?: unknown; name?: unknown; base?: unknown; tokens?: unknown };
  try {
    r = JSON.parse(text);
  } catch {
    return 'it is not JSON.';
  }
  if (!r || typeof r !== 'object' || r.format !== THEME_FORMAT) return 'it is not a theme file.';
  if (typeof r.version !== 'number' || r.version > THEME_VERSION) return 'it was made by a newer version of the app.';
  const base = typeof r.base === 'string' && THEMES[r.base] ? r.base : 'dark';
  const tokens = cleanTokens(r.tokens);
  if (!Object.keys(tokens).length) return 'it has no colours.';
  for (const [k, v] of Object.entries(tokens)) if (THEMES[base]!.tokens[k] === v) delete tokens[k];
  return { base, ...(typeof r.name === 'string' && r.name.trim() ? { name: r.name.trim().slice(0, 80) } : {}), tokens };
}

/** Put a theme on a window's document. */
export function applyTheme(view: Window, s: ThemeState) {
  const { scheme, tokens } = resolveTheme(s);
  const st = view.document.documentElement.style;
  for (const t of TOKENS) st.setProperty(t.key, tokens[t.key] ?? '');
  st.colorScheme = scheme;
}
