// PROTOTYPE, throwaway: what the host needs of a rich-text library. Each candidate implements this.
import type { Json } from '@chimerikal/plugin-api';
export type Cause = 'change' | 'undo' | 'redo' | 'reload';
export interface Host { changed(): void }
export interface Engine {
  /** Show this data. After an undo or redo, the caret goes to the change; otherwise it stays where it was. */
  setDoc(data: Json, cause: Cause): void;
  getDoc(): Json;
  run(cmd: 'bold' | 'italic' | 'h1' | 'p' | 'list' | 'image' | 'grid'): void;
  focus(): void;
  destroy(): void;
  /** For the tests: the library's own objects. */
  raw: unknown;
}
export type MakeEngine = (el: HTMLElement, data: Json, host: Host) => Engine;
export const IMG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="24"><rect width="36" height="24" rx="4" fill="#4a8cff"/><circle cx="18" cy="12" r="7" fill="#f0b43c"/></svg>');
