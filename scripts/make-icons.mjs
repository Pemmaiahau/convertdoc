/**
 * Renders the PWA icons, Apple touch icon and the default Open Graph image
 * from inline SVG/HTML using Playwright's bundled Chromium (no extra deps).
 * Run once after `npx playwright install chromium`; outputs go to public/.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const pub = new URL('../public/', import.meta.url);
const svg = readFileSync(new URL('favicon.svg', pub), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage();

async function renderSvg(size, file, { padding = 0, bg = 'transparent' } = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:${bg};display:grid;place-items:center;width:${size}px;height:${size}px">${svg.replace(
      '<svg ',
      `<svg width="${size - padding * 2}" height="${size - padding * 2}" `,
    )}</body></html>`,
  );
  const buf = await page.screenshot({ type: 'png', omitBackground: bg === 'transparent' });
  writeFileSync(new URL(file, pub), buf);
  console.log('wrote', file);
}

await renderSvg(192, 'icon-192.png');
await renderSvg(512, 'icon-512.png', { padding: 48, bg: '#4f46e5' });
await renderSvg(180, 'apple-touch-icon.png', { bg: '#4f46e5' });

// Open Graph image 1200×630
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<html><body style="margin:0;width:1200px;height:630px;background:linear-gradient(135deg,#312e81,#4f46e5 60%,#0ea5e9);font-family:Segoe UI,Inter,system-ui,sans-serif;color:#fff;display:flex;align-items:center;padding:0 80px;box-sizing:border-box">
  <div style="display:flex;align-items:center;gap:40px">
    <div style="width:160px;height:160px">${svg.replace('<svg ', '<svg width="160" height="160" ')}</div>
    <div>
      <div style="font-size:84px;font-weight:800;letter-spacing:-2px">PixelFit</div>
      <div style="font-size:36px;opacity:.95;margin-top:8px">Image &amp; PDF tools that stay on your device</div>
      <div style="font-size:26px;opacity:.8;margin-top:18px">Resize · Compress · Convert · Split · Merge · No uploads</div>
    </div>
  </div></body></html>`);
writeFileSync(new URL('og-default.png', pub), await page.screenshot({ type: 'png' }));
console.log('wrote og-default.png');

await browser.close();
