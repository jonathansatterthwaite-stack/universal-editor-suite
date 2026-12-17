// Builds the public site into _site/: the app as a browser demo, the HTML mockups, the prototypes and an index.
// Run: npm run site. GitHub Pages deploys the same folder (.github/workflows/pages.yml).
import { execSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const out = '_site';
rmSync(out, { recursive: true, force: true });
// A relative base, so the demo works under any path (here /universal-editor-suite/demo/).
// The demo is for trying the app, so it has the example Documents (plugins/example-documents), which a release leaves out.
execSync(`npm run build -w @chimerikal/desktop -- --base=./ --outDir=../../${out}/demo --emptyOutDir`, { stdio: 'inherit', env: { ...process.env, VITE_EXAMPLES: '1' } });
for (const dir of ['mockups', 'prototypes']) cpSync(dir, `${out}/${dir}`, { recursive: true, filter: f => !f.endsWith('.sh') });
cpSync('docs/images', `${out}/images`, { recursive: true });

// The mockup list comes from docs/DESIGN.md's table, so the two never disagree.
const rows = [...readFileSync('docs/DESIGN.md', 'utf8').matchAll(/^\| (\d\d) \| \[([^\]]+)\]\([^)]*\) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)];
const files = new Map(execSync('git ls-files mockups', { encoding: 'utf8' }).split('\n').filter(f => /\/\d\d-.*\.html$/.test(f)).map(f => [f.slice(8, 10), f.slice(8)]));
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cards = rows
  .filter(([, n]) => files.has(n))
  .map(([, n, title, shows, , built]) => `<a class="card" href="mockups/${files.get(n)}"><img loading="lazy" src="images/${files.get(n).replace('.html', '.png')}" alt=""><b>${n} · ${esc(title)}</b><span>${esc(shows.trim())}</span><span>${esc(built.trim())}</span></a>`)
  .join('\n');
writeFileSync(`${out}/index.html`, readFileSync('site/index.html', 'utf8').replace('<!-- MOCKUPS -->', cards));
writeFileSync(`${out}/.nojekyll`, '');
console.log(`Site built in ${out}/ with ${rows.length} mockups.`);
