/** Types for the parts of dataviz.js (ported from the DV1 prototype) that the plugin entry point uses. */
import type { Json, MenuItemSpec } from '@blgui/plugin-api';

export interface VizHost {
  notify(html: string, kind?: string): void;
  commit(label: string, state: Json): void;
  select(id: string | null): void;
  undo(): void;
  redo(): void;
  focused(): boolean;
  menu(anchor: HTMLElement, items: MenuItemSpec[]): void;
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
  fromHost(state: Json, cause: 'change' | 'undo' | 'redo', label: string): void;
  fromHostSel(id: string | null): void;
  op(target: string, op: string, args?: Record<string, unknown>): boolean;
  setRep(rep: string): void;
  opOnSelection(op: string, args?: Record<string, unknown>): boolean;
  deleteSelected(): boolean;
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
  create(regions: { main: HTMLElement; header?: HTMLElement; toolbar?: HTMLElement; sidebar?: HTMLElement; footer?: HTMLElement }, opts?: VizOptions): Viz;
  KIND: Record<Coll['kind'], { caption: string; facts: [string, string][]; cost: [string, string][] }>;
  LANG: Record<'py' | 'js', { label: string; elType(v: unknown): string }>;
  typeName(c: Coll, lang: 'py' | 'js'): string;
  lit(v: unknown, lang: 'py' | 'js'): string;
  EXAMPLES: Record<string, { label: string }>;
};
