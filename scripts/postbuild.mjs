/**
 * Post-build checks for the Cloudflare free plan:
 *  - every file in dist/ must be <= 25 MiB
 *  - total file count must be <= 20,000
 * Also copies worker-related static files if needed and prints a summary.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const MAX_FILE = 25 * 1024 * 1024;
const MAX_COUNT = 20_000;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(DIST);
let total = 0;
let failed = false;
for (const f of files) {
  const size = statSync(f).size;
  total += size;
  if (size > MAX_FILE) {
    console.error(`✖ ${relative(DIST, f)} is ${(size / 1024 / 1024).toFixed(1)} MiB (> 25 MiB asset limit)`);
    failed = true;
  }
}
if (files.length > MAX_COUNT) {
  console.error(`✖ ${files.length} files exceeds the 20,000 file limit`);
  failed = true;
}
console.log(`dist/: ${files.length} files, ${(total / 1024 / 1024).toFixed(2)} MiB total`);
if (failed) process.exit(1);

/* ---------- robots.txt with the real site URL ---------- */
const SITE = (process.env.PUBLIC_SITE_URL || 'https://pixelfit.pages.dev').replace(/\/$/, '');
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *
Allow: /
Disallow: /api/
Disallow: /share
Disallow: /offline

Sitemap: ${SITE}/sitemap-index.xml
`);

/* ---------- Service worker with precache manifest ---------- */
const rel = (f) => '/' + relative(DIST, f).split(sep).join('/');
const html = files.filter((f) => f.endsWith('.html'));
const pageUrls = html.map((f) => {
  const r = rel(f).replace(/\.html$/, '');
  return r === '/index' ? '/' : r.replace(/\/index$/, '');
});
// Core = every asset referenced directly by an HTML page (CSS, islands, hoisted scripts).
const core = new Set();
for (const f of html) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)) core.add(m[1]);
}
const staticExtras = ['/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];
const precache = [...new Set([...pageUrls, ...core, ...staticExtras])];
const optional = files
  .map(rel)
  .filter((r) => r.startsWith('/_astro/') && !core.has(r))
  .sort();
const version = createHash('sha256').update(JSON.stringify([precache, optional])).digest('hex').slice(0, 12);
const template = readFileSync(new URL('../src/sw/sw.template.js', import.meta.url), 'utf8');
const sw = template.replaceAll('__VERSION__', version).replaceAll('__PRECACHE__', () => JSON.stringify(precache)).replaceAll('__OPTIONAL__', () => JSON.stringify(optional));
writeFileSync(join(DIST, 'sw.js'), sw);
console.log(`sw.js: version ${version}, ${precache.length} precached, ${optional.length} on-demand assets`);
