import { For, Show, onSettled } from 'solid-js';

export type MenuItem =
  | 'sep'
  | { header: string }
  | { label: string; sub?: string; checked?: boolean; disabled?: boolean; run?: () => void };

/** A popup menu at a viewport position. Closes on choosing an item, Esc, or a press outside it. */
export function Menu(props: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  let el!: HTMLDivElement;
  onSettled(() => {
    // Keep the menu on screen.
    const r = el.getBoundingClientRect();
    if (r.right > innerWidth - 4) el.style.left = Math.max(4, innerWidth - r.width - 4) + 'px';
    if (r.bottom > innerHeight - 4) el.style.top = Math.max(4, innerHeight - r.height - 4) + 'px';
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
        const i = bs.indexOf(document.activeElement as HTMLButtonElement);
        bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus();
      }
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  });
  return (
    <div class="menu blg-menu" role="menu" ref={el} style={{ left: props.x + 'px', top: props.y + 'px' }} onContextMenu={e => e.preventDefault()}>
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
              onClick={() => {
                props.onClose();
                it.run?.();
              }}
            >
              <span class="blg-check">{it.checked ? '✓' : ''}</span>
              {it.label}
              <Show when={it.sub}>
                <span class="sub">{it.sub}</span>
              </Show>
            </button>
          )
        }
      </For>
    </div>
  );
}
