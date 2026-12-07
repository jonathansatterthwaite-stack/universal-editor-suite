/** Layout data model (docs/PLAN.md §4.1). Pure data: no DOM, no classes, safe to JSON-serialize. */

export type VertId = string;
export type AreaId = string;

/**
 * A shared corner. Positions are normalized 0..1 of the window size, with y growing downwards
 * (screen coordinates): (0,0) is the window's top-left corner.
 */
export interface Vert {
  id: VertId;
  x: number;
  y: number;
}

/** The editor an Area shows. `key` identifies the live instance, so a moved or swapped Area keeps its DOM. */
export interface EditorRef {
  type: string;
  state: unknown;
  key: string;
}

/** Which regions an Area shows and how big they are, by region id. */
export type RegionLayoutState = Record<string, { hidden?: boolean; size?: number }>;

export interface Area {
  id: AreaId;
  /** Corners: bottom-left, top-left, top-right, bottom-right. */
  v1: VertId;
  v2: VertId;
  v3: VertId;
  v4: VertId;
  editor: EditorRef;
  /** Remembered state per editor type, so switching back restores it (Blender's spacedata list). */
  editorHistory: Record<string, unknown>;
  regions: RegionLayoutState;
}

export interface Layout {
  version: number;
  verts: Record<VertId, Vert>;
  areas: Record<AreaId, Area>;
  /** Present while one Area is maximized: the layout to go back to. */
  maximized?: { area: AreaId; saved: Layout };
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type Side = 'left' | 'right' | 'top' | 'bottom';

/** 'vertical' splits into left and right parts (a vertical divider); 'horizontal' into top and bottom. */
export type SplitDir = 'vertical' | 'horizontal';

/** A run of connected, collinear Area sides. `vertical` lines have constant x and move along x. */
export interface Divider {
  orient: 'vertical' | 'horizontal';
  pos: number;
  from: number;
  to: number;
  /** One Area side on the line, to pass to `moveEdge`. */
  edge: EdgeRef;
  /** Every vert on the line. */
  verts: VertId[];
}

/** An Area side, named by its two corner verts. */
export interface EdgeRef {
  a: VertId;
  b: VertId;
}

/** Minimum Area size, normalized to the window. */
export type MinSize = { w: number; h: number } | ((area: Area) => { w: number; h: number });

export class LayoutError extends Error {
  constructor(
    public code:
      | 'no-area'
      | 'no-edge'
      | 'too-small'
      | 'not-adjacent'
      | 'border'
      | 'maximized'
      | 'not-maximized'
      | 'same-area'
      | 'invalid'
      | 'version',
    message: string,
  ) {
    super(message);
    this.name = 'LayoutError';
  }
}

export const isError = (r: unknown): r is LayoutError => r instanceof LayoutError;
