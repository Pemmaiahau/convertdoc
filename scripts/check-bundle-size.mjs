/**
 * Bundle-size budget. Fails CI if any JS chunk or the per-page JS exceeds
 * the limits. Sizes are gzip (what the browser actually downloads).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ASTRO = join(DIST, '_astro');

// Budgets (gzip bytes). Tool-specific codec chunks are allowed to be larger
// than shared chunks because they only load when that tool opens.
const BUDGET = {
  sharedChunk: 90 * 1024, // react-dom + shared runtime
  toolChunk: 400 * 1024, // a codec/WASM glue chunk for one tool
  heavyCodec: 8 * 1024 * 1024, // libheif ships its WASM inline (base64); loaded only for HEIC files
  pageTotal: 180 * 1024, // all JS referenced by one HTML page
  css: 40 * 1024,
};

const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

let failed = false;
const chunks = new Map();
const pagesHtml = readdirSync(DIST, { recursive: true })
  .filter((f) => String(f).endsWith('.html'))
  .map((f) => readFileSync(join(DIST, String(f)), 'utf8'));
// Chunks a page loads directly (scripts, islands, modulepreload) are "shared":
// they hit first paint. Everything else is lazy and loads only inside a tool.
const shared = new Set(pagesHtml.flatMap((h) => [...h.matchAll(/\/_astro\/([^"'\s]+\.js)/g)].map((m) => m[1])));
for (const f of readdirSync(ASTRO)) {
  const buf = readFileSync(join(ASTRO, f));
  const size = gz(buf);
  chunks.set(f, size);
  if (f.endsWith('.css') && size > BUDGET.css) {
    console.error(`✖ CSS ${f}: ${kb(size)} > ${kb(BUDGET.css)}`);
    failed = true;
  }
  if (f.endsWith('.js') || f.endsWith('.mjs')) {
    const isHeavy = /libheif|avif_enc|avif_dec/i.test(f);
    const limit = isHeavy ? BUDGET.heavyCodec : shared.has(f) ? BUDGET.sharedChunk : BUDGET.toolChunk;
    if (size > limit) {
      console.error(`✖ JS ${f}: ${kb(size)} > ${kb(limit)}${shared.has(f) ? ' (loaded by a page)' : ''}`);
      failed = true;
    }
  }
}

// Per-page: sum of JS referenced by each HTML page (script src + modulepreload).
const pages = readdirSync(DIST).filter((f) => f.endsWith('.html'));
for (const page of pages) {
  const html = readFileSync(join(DIST, page), 'utf8');
  const refs = [...html.matchAll(/\/_astro\/([^"']+\.js)/g)].map((m) => m[1]);
  const total = [...new Set(refs)].reduce((a, f) => a + (chunks.get(f) ?? 0), 0);
  const line = `${page.padEnd(28)} ${kb(total).padStart(10)} (${new Set(refs).size} chunks)`;
  if (total > BUDGET.pageTotal) {
    console.error(`✖ ${line} > ${kb(BUDGET.pageTotal)}`);
    failed = true;
  } else if (page === 'index.html' || page === 'resize-image.html') {
    console.log(`  ${line}`);
  }
}

const biggest = [...chunks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('Largest chunks (gzip):');
for (const [f, s] of biggest) console.log(`  ${kb(s).padStart(10)}  ${f}`);
if (failed) {
  console.error('Bundle size budget exceeded.');
  process.exit(1);
}
console.log('✓ Bundle sizes within budget');
