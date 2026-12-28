/** A picture in the text: shown from the file the Document refers to, and sized by its corner. */
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { isAttachment } from './model';

export interface ImageHost {
  get(src: string): Promise<Blob | undefined>;
  /** A missing one may be there now. */
  onChange(f: () => void): () => void;
  resize(pos: number, width: number): void;
}

/** A picture's own width in pixels (0 if it has none, as an SVG may). Throws if it cannot be shown. */
export async function measure(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function imageView(node: PMNode, view: EditorView, pos: () => number | undefined, host: ImageHost): NodeView {
  const dom = document.createElement('span'), img = document.createElement('img'), none = document.createElement('span'), corner = document.createElement('span');
  dom.className = 'fl-img';
  none.className = 'fl-img-none';
  corner.className = 'fl-img-size';
  img.draggable = false;
  img.decoding = 'async';
  dom.append(img, none, corner);
  let url: string | undefined;
  let gone = false;
  let shown: unknown;

  const free = () => {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  };
  const missing = (on: boolean) => {
    dom.classList.toggle('missing', on);
    const src = String(node.attrs.src);
    const about = node.attrs.alt ? `${node.attrs.alt}\n` : '';
    none.textContent = on ? (isAttachment(src) ? `${about}Image not found: ${src.slice('attachment:'.length)}` : `${about}This image is not part of the Project, so it is not loaded.`) : '';
  };
  const load = async () => {
    const src: unknown = node.attrs.src;
    shown = src;
    const file = isAttachment(src) || /^data:/i.test(String(src)) ? await host.get(String(src)).catch(() => undefined) : undefined;
    if (gone || node.attrs.src !== src) return;
    free();
    if (!file) return missing(true);
    missing(false);
    img.src = url = URL.createObjectURL(file);
  };
  img.addEventListener('error', () => url && missing(true));
  const draw = () => {
    img.alt = node.attrs.alt;
    img.title = node.attrs.alt;
    img.style.width = node.attrs.width ? `${node.attrs.width}px` : '';
    if (node.attrs.src !== shown) void load();
  };
  draw();
  const off = host.onChange(() => dom.classList.contains('missing') && void load());

  corner.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    corner.setPointerCapture(e.pointerId);
    const start = img.getBoundingClientRect().width, x = e.clientX, most = dom.parentElement!.clientWidth || Infinity;
    const back = getComputedStyle(dom).direction === 'rtl' ? -1 : 1;
    let width = start;
    const move = (m: PointerEvent) => {
      width = Math.round(Math.max(16, Math.min(most, start + (m.clientX - x) * back)));
      img.style.width = `${width}px`;
    };
    const end = (u: PointerEvent) => {
      corner.removeEventListener('pointermove', move);
      corner.removeEventListener('pointerup', end);
      corner.removeEventListener('pointercancel', end);
      const at = pos();
      if (u.type === 'pointerup' && Math.abs(width - start) >= 1 && at !== undefined) host.resize(at, width);
      draw();
    };
    corner.addEventListener('pointermove', move);
    corner.addEventListener('pointerup', end);
    corner.addEventListener('pointercancel', end);
  });

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      draw();
      return true;
    },
    stopEvent: e => e.target === corner,
    ignoreMutation: () => true,
    destroy() {
      gone = true;
      off();
      free();
    },
  };
}
