/**
 * Where a link in a Document goes: out to the browser (or the mail or phone app), or to a file of the Project.
 * Anything else a Document from elsewhere may hold, such as `javascript:` or `file:`, goes nowhere.
 */
export type LinkTarget = { address: string } | { file: string };

/** The desktop app checks the same list again (`open_url` in `src-tauri/src/links.rs`). */
const OUT = ['http:', 'https:', 'mailto:', 'tel:'];
/** Stands for the Project's folder while an address is worked out. */
const HERE = 'https://project.invalid';

/** `dir`: the folder in the Project of the Document that has the link. */
export function linkTarget(href: string, dir = ''): LinkTarget | undefined {
  try {
    const url = new URL(href.trim(), `${HERE}/${dir.split('/').map(encodeURIComponent).join('/')}${dir && '/'}`);
    if (url.origin !== HERE) return OUT.includes(url.protocol) ? { address: url.href } : undefined;
    const file = decodeURIComponent(url.pathname).slice(1);
    return file ? { file } : undefined;
  } catch {
    return undefined;
  }
}
