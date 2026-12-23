import { For, Show, onSettled } from 'solid-js';
import { setTooltip, type TipSource } from './tooltip';

export type MenuItem =
  | 'sep'
  | { header: string }
  | {
      label: string;
      sub?: string;
      keys?: string;
      checked?: boolean;
      disabled?: boolean;
      run?: () => void;
      /**
       * Show what the item will do while it is pointed at or focused, such as which Area Join Areas keeps and which
       * it removes. Returns the function that takes the preview away.
       */
      preview?: () => () => void;
      /** Its tooltip, beside the menu. */
      tip?: TipSource;
    };

type Action = Exclude<MenuItem, 'sep' | { header: string }>;

/**
 * A popup menu at a viewport position. Closes on choosing an item, Esc, or a press outside it. It can be drawn in
 * any of the app's windows, so it listens to the window it is in, not the global one.
 */
export function Menu(props: { x: number; y: number; items: MenuItem[]; onClose: () => void; onSide?: (dir: -1 | 1) => void }) {
  let el!: HTMLDivElement;
  // The item whose preview is on screen, and how to take it away.
  let shown: Action | undefined, hide: (() => void) | undefined;
  const preview = (it: Action | undefined) => {
    if (it === shown) return;
    hide?.();
    shown = it;
    hide = it && !it.disabled ? it.preview?.() : undefined;
  };
  const unpreview = (it: Action) => shown === it && preview(undefined);
  onSettled(() => {
    const view = el.ownerDocument.defaultView!;
    // Keep the menu on screen.
    const r = el.getBoundingClientRect();
    if (r.right > view.innerWidth - 4) el.style.left = Math.max(4, view.innerWidth - r.width - 4) + 'px';
    if (r.bottom > view.innerHeight - 4) el.style.top = Math.max(4, view.innerHeight - r.height - 4) + 'px';
    const first = el.querySelector<HTMLButtonElement>('button:not(:disabled)');
    first?.focus({ preventScroll: true });
    const down = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) props.onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const bs = [...el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        const i = bs.indexOf(el.ownerDocument.activeElement as HTMLButtonElement);
        bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus();
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && props.onSide) {
        e.preventDefault();
        e.stopPropagation();
        props.onSide(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    view.addEventListener('pointerdown', down, true);
    view.addEventListener('keydown', key, true);
    return () => {
      preview(undefined);
      view.removeEventListener('pointerdown', down, true);
      view.removeEventListener('keydown', key, true);
    };
  });
  return (
    <div class="menu ck-menu" role="menu" ref={el} style={{ left: props.x + 'px', top: props.y + 'px' }} onContextMenu={e => e.preventDefault()}>
      <For each={props.items}>
        {it =>
          it === 'sep' ? (
            <div class="sep" />
          ) : 'header' in it ? (
            <div class="mh">{it.header}</div>
          ) : (
            <button
              type="button"
              role="menuitem"
              class={['mi', { dim: !!it.disabled }]}
              disabled={!!it.disabled}
              ref={b => it.tip && setTooltip(b, it.tip)}
              onPointerEnter={() => preview(it)}
              onPointerLeave={() => unpreview(it)}
              // Focus from the keyboard previews too; the focus a menu gives its first item on opening does not.
              onFocus={e => e.currentTarget.matches(':focus-visible') && preview(it)}
              onBlur={() => unpreview(it)}
              onClick={() => {
                preview(undefined);
                props.onClose();
                it.run?.();
              }}
            >
              <span class="ck-check">{it.checked ? '✓' : ''}</span>
              {it.label}
              <Show when={it.sub}>
                <span class="sub">{it.sub}</span>
              </Show>
              <Show when={it.keys}>
                <span class="ck-keys">{it.keys}</span>
              </Show>
            </button>
          )
        }
      </For>
    </div>
  );
}
