// The page for `tauri dev`: uses this app's dev server if one is already running, such as the browser preview, and
// starts one if not. Tauri always runs this, with the same settings, so the Rust side is not compiled again for either.
import { fileURLToPath } from 'node:url';
import { createServer, loadConfigFromFile } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { config } = await loadConfigFromFile({ command: 'serve', mode: 'development' }, undefined, root);
const url = `http://${config.server.host}:${config.server.port}/`;

/** What answers there: nothing, or a page. Another program's page must not get the app's access to files. */
const page = await fetch(url, { signal: AbortSignal.timeout(5000) }).then(r => r.text(), e => (e.cause?.code === 'ECONNREFUSED' ? undefined : ''));
if (page === undefined) {
  const server = await createServer({ root });
  await server.listen();
  server.printUrls();
} else if (page.includes('<title>Chimerikal</title>') && page.includes('/src/main.ts')) {
  console.log(`Using the dev server already running at ${url}`);
} else {
  console.error(`Another program is using ${url}, which this app needs. Close that program and try again.`);
  process.exitCode = 1;
}
