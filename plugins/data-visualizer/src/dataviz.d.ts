/** Types for the parts of dataviz.js (ported from the DV1 prototype) that the plugin entry point uses. */
import type { Json, MenuItemSpec } from '@chimerikal/plugin-api';
import type { Coll, Lang, Stuck } from './code';
import type { PlotLook } from './plot';

export interface VizHost {
  notify(html: string, kind?: string): void;
  /**
   * Put the values in the Document. `no`: its file cannot hold them, and why. Else what the Document has now, and
   * whether that is `same` as what was asked for: JSON has a list for a set.
   */
  commit(label: string, state: Json): { no: string } | { no?: undefined; state: Json; same: boolean };
  /** What the file is written in, and what it could be. */
  language(): Lang;
  languages: Partial<Record<Lang, string>>;
  setLanguage(lang: Lang): void;
  /** What of the file is not shown, and why, if anything. */
  problem(): { line: number; text: string } | undefined;
  /** Go to a line of the file in a Text Editor. */
  showLine(line: number): void;
  /** Whether code besides the collections says this name. */
  uses(name: string): boolean;
  /** Why the collections cannot be in this order, if something is against it. */
  stuck(names: string[]): Stuck | undefined;
  select(id: string | null): void;
  undo(): void;
  redo(): void;
  focused(): boolean;
  menu(anchor: HTMLElement, items: MenuItemSpec[]): void;
  /** Cut, Copy, Paste and Duplicate, for what is selected. */
  editMenu(): MenuItemSpec[];
  /** Run a dataviz.* Command on this editor's Document and return its result. */
  run(command: string, args: Record<string, unknown>): unknown;
}

export interface VizOptions {
  lang?: Lang;
  speed?: number;
  rep?: string;
  /** The collection a Table or a Plot shows. */
  target?: string;
  /** What the Plot of each collection shows. */
  plot?: Record<string, PlotLook>;
  state?: Json;
  host?: VizHost;
}

export interface Viz {
  readonly state: Json;
  readonly options: { lang: Lang; speed: number; rep: string; target?: string; plot: Record<string, PlotLook> };
  fromHost(state: Json, cause: 'change' | 'undo' | 'redo' | 'reload', label: string): void;
  fromHostSel(id: string | null): void;
  op(target: string, op: string, args?: Record<string, unknown>): boolean;
  setRep(rep: string): void;
  setLang(lang: Lang): void;
  /** Where Commands arrive, with full arguments. */
  exec: {
    op(target: string, op: string, args?: Record<string, unknown>): unknown;
    /** New Collections, as one Undo step. */
    add(list: { name: string; value: unknown }[]): unknown;
    schema(graph: string, schema: unknown): unknown;
    graph(graph: string, label: string, change: unknown): boolean;
  };
  opOnSelection(op: string, args?: Record<string, unknown>): boolean;
  deleteSelected(): boolean;
  replay(): unknown;
  readonly selectedKind: Coll['kind'] | null;
  dispose(): void;
}

export type { Coll } from './code';

export declare const DataViz: {
  create(regions: { main: HTMLElement; header?: HTMLElement; toolbar?: HTMLElement; sidebar?: HTMLElement }, opts?: VizOptions): Viz;
  KIND: Record<Coll['kind'], { caption: string; facts: [string, string][]; cost: [string, string][] }>;
  LANG: Record<Lang, { label: string; elType(v: unknown): string }>;
  typeName(c: Coll, lang: Lang): string;
  lit(v: unknown, lang: Lang): string;
};
