/** Types for drag.js: one pointer drag, shared by every drag in the Data Visualizer. */
export declare function track(
  e: PointerEvent,
  on: {
    /** False refuses the drag. */
    start?(): boolean | void;
    move?(e: PointerEvent): void;
    drop?(e: PointerEvent): void;
    cancel?(): void;
    after?(): void;
    threshold?: number;
  },
): void;
