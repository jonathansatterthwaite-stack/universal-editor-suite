/** Types for the parts of dataviz.js (ported from the DV1 prototype) that the plugin entry point uses. */
import type { Json, MenuItemSpec } from '@chimerikal/plugin-api';

export interface VizHost {
  notify(html: string, kind?: string): void;
  commit(label: string, state: Json): void;
  select(id: string | null): void;
  undo(): void;
  redo(): void;
  focused(): boolean;
  menu(anchor: HTMLElement, items: MenuItemSpec[]): void;
  /** Run a dataviz.* Command on this editor's Document and return its result. */
  run(command: string, args: Record<string, unknown>): unknown;
}

export interface VizOptions {
  lang?: 'py' | 'js';
  speed?: number;
  preset?: string;
  rep?: string;
  state?: Json;
  host?: VizHost;
}

export interface Viz {
  readonly state: Json;
  readonly options: { lang: 'py' | 'js'; speed: number; rep: string; preset: string };
  fromHost(state: Json, cause: 'change' | 'undo' | 'redo' | 'reload', label: string): void;
  fromHostSel(id: string | null): void;
  op(target: string, op: string, args?: Record<string, unknown>): boolean;
  setRep(rep: string): void;
  /** Where Commands arrive, with full arguments. */
  exec: {
    op(target: string, op: string, args?: Record<string, unknown>): unknown;
    load(example: string): boolean;
    add(name: string, value: unknown): unknown;
    schema(graph: string, schema: unknown): unknown;
    graph(graph: string, label: string, change: unknown): boolean;
  };
  opOnSelection(op: string, args?: Record<string, unknown>): boolean;
  deleteSelected(): boolean;
  replay(): unknown;
  readonly selectedKind: Coll['kind'] | null;
  dispose(): void;
}

export interface Coll {
  id: string;
  kind: 'list' | 'tuple' | 'set' | 'dict' | 'record' | 'linked';
  items: { id: string; k?: Json; v: Json | Coll }[];
  name?: string;
  type?: string;
}

export declare const DataViz: {
  create(regions: { main: HTMLElement; header?: HTMLElement; toolbar?: HTMLElement; sidebar?: HTMLElement }, opts?: VizOptions): Viz;
  KIND: Record<Coll['kind'], { caption: string; facts: [string, string][]; cost: [string, string][] }>;
  LANG: Record<'py' | 'js', { label: string; elType(v: unknown): string }>;
  typeName(c: Coll, lang: 'py' | 'js'): string;
  lit(v: unknown, lang: 'py' | 'js'): string;
  EXAMPLES: Record<string, { label: string }>;
};
