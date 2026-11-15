/**
 * Copies third-party runtime files that must be served from our own origin at
 * fixed paths (not content-hashed): the tesseract.js WASM cores, which the
 * OCR worker resolves relative to `corePath`. Runs before dev and build.
 */
import { copyFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const src = join(root, 'node_modules', 'tesseract.js-core');
const dest = join(root, 'public', 'vendor', 'tesseract');
mkdirSync(dest, { recursive: true });

// Only the LSTM cores (we use OEM.LSTM_ONLY): plain, simd and relaxed-simd.
const wanted = readdirSync(src).filter((f) => /^tesseract-core(-relaxedsimd|-simd)?-lstm\.(wasm|wasm\.js|js)$/.test(f));
let copied = 0;
for (const f of wanted) {
  const from = join(src, f);
  const to = join(dest, f);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) {
    copyFileSync(from, to);
    copied++;
  }
}
console.log(`vendor: ${wanted.length} tesseract core files in public/vendor/tesseract (${copied} copied)`);
