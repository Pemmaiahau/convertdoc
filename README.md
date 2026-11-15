# PixelFit

Fast, private image & PDF toolkit that runs entirely in the browser. Built with
Astro 7, React 19, Tailwind 4 and WebAssembly codecs; deployed to Cloudflare
Workers Static Assets on the free plan.

> Status: all six phases complete. 30 tools for images, PDFs and Office files run entirely in the browser. See `DECISIONS.md` for design choices and `PROMPT.md` for the original specification.

## Run locally

```bash
npm install
npm run fixtures        # generate tests/fixtures (once)
npm run dev             # http://localhost:4321
```

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run build` | Production build to `dist/` + Cloudflare asset-limit checks |
| `npm run preview` | Serve the production build locally |
| `npm run check` | `astro check` + type-check the Worker |
| `npm test` | Vitest unit tests (size maths, naming, page ranges, SSRF guard, i18n, sniffing) |
| `npx playwright test` | End-to-end tests on Desktop Chrome, iPhone 13 (WebKit), Pixel 7 and iPad |
| `npm run test:a11y` | Only the axe-core accessibility tests |
| `npm run size` | Bundle-size budget check against `dist/` |
| `npm run lhci` | Lighthouse CI (mobile, ≥ 90 on all four categories). Starts `astro preview`; needs Chrome or `CHROME_PATH` pointing at Playwright's Chromium |
| `npm run icons` | Render PWA icons and the OG image from `public/favicon.svg` |
| `npm run worker:dev` | Run the Cloudflare Worker + built assets with wrangler |

First-time Playwright setup: `npx playwright install chromium webkit`.

## Environment variables

All are optional and public (baked in at build time). Copy `.env.example` to `.env`.

| Variable | Purpose |
| --- | --- |
| `PUBLIC_SITE_URL` | Canonical origin for links, sitemap and JSON-LD |
| `PUBLIC_CF_ANALYTICS_TOKEN` | Cloudflare Web Analytics token (cookieless). Empty = no analytics |
| `PUBLIC_ADS_ENABLED` | `true` to render ad slots (off by default) |
| `PUBLIC_PRO_ENABLED` | `true` to multiply tool limits (payments are not implemented) |

Worker variables live in `wrangler.toml` (`FETCH_PROXY_MAX_BYTES`,
`FETCH_PROXY_BLOCKLIST`). There are no secrets in the app itself.

## Deploy

```bash
npm run build
npx wrangler login       # once
npx wrangler deploy
```

GitHub Actions (`.github/workflows/deploy.yml`) deploys on every push to `main`
and uploads a preview version for every pull request. Add these repository
secrets: `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit) and
`CLOUDFLARE_ACCOUNT_ID`. Optional repository variables: `PUBLIC_SITE_URL`,
`PUBLIC_CF_ANALYTICS_TOKEN`.

### Custom domain

1. Add your domain to Cloudflare (DNS managed by Cloudflare).
2. In the dashboard open **Workers & Pages → pixelfit → Settings → Domains & Routes → Add → Custom domain**, enter the hostname (for example `pixelfit.example.com`) and confirm. Cloudflare creates the DNS record and certificate.
3. Set `PUBLIC_SITE_URL=https://pixelfit.example.com` as a repository variable (or in `.env` for local builds) and redeploy so canonical URLs, sitemap and `robots.txt` match.

## Project layout

```
src/
  tools/registry.ts     tool definitions: nav, grid, routes, SEO, sitemap
  tools/loaders.ts      slug → lazy import of each tool module
  tools/<slug>/         one folder per tool (UI, engine, worker, tests)
  lib/                  shared: file queue, validation, ZIP, download/share, units, naming, workers
  components/ui         design system (React)
  components/files      drop zone, queue, download bar, before/after
  components/tool       ToolShell island + tool page template
  i18n/                 en.ts (source of truth), hi.ts, tools.hi.ts
  pages/                thin routes for en and /hi
worker/                 Cloudflare Worker: /api/fetch-url proxy (SSRF-guarded), /api/health
tests/unit, tests/e2e, tests/fixtures
scripts/                fixtures, icons, post-build limits, bundle budget
```

## Add a new tool

1. Append an entry to `src/tools/registry.ts` (slug, category, icon, accept,
   limits, English copy, FAQ, related). The homepage, nav, footer, `/slug` and
   `/hi/slug` routes, SEO tags and the sitemap are generated from it.
2. Create `src/tools/<slug>/index.ts` exporting a `ToolModule`:
   `{ engine, OptionsPanel }`. The engine's `process()` must do the heavy work
   in a Web Worker (see `src/lib/workers/passthrough-engine.ts` for the pattern).
3. Register it in `src/tools/loaders.ts`: `'<slug>': () => import('./<slug>')`
   and set `status: 'ready'` in the registry.
4. Optionally add Hindi copy in `src/i18n/tools.hi.ts`.
5. Add an e2e test in `tests/e2e/` using fixtures from `tests/fixtures/`.

## Add a preset

Resize presets live in `src/tools/resize-image/presets.json`, grouped as
`social`, `india`, `visa` and `generic`. Each preset has an `id`, a `name`, a
size in pixels (`width`/`height`) or physical units (`widthMm`/`heightMm` +
`dpi`), and optionally `fit`, `format`, `maxKb`, `minKb` and `noEnlarge`.
Groups with `verify: true` show the "verify with the official notification"
warning. The unit test `tests/unit/target-size.test.ts` validates the file.

## Office tools

`src/lib/office/` holds the `ConverterEngine` interface and the browser
implementation: `docx.ts` (docx-preview + print/html2canvas), `xlsx.ts`
(SheetJS), `pptx.ts` (JSZip OOXML reader), `pdf-to-docx.ts` + `text-layout.ts`
(pdf.js text layer → `docx`), `ocr.ts` (tesseract.js) and `classify.ts`
(magic-byte checks). `npm run vendor` copies the Tesseract WASM cores into
`public/vendor/tesseract` (it runs automatically before `dev` and `build`).

## PWA and offline

`public/manifest.webmanifest` declares the app and the Share Target. The
service worker is generated by `scripts/postbuild.mjs` from
`src/sw/sw.template.js` on every build; `src/lib/pwa.ts` holds the install
prompt, offline-cache and shared-file helpers used by the `AppControls` and
`ShareReceiver` islands. Test offline behaviour with `npx astro preview` (the
worker registers only in production builds).

## PDF pipeline

`src/lib/pdf/` holds `pdf.worker.ts` (pdf-lib operations and qpdf-wasm for
encryption), `pdfjs.ts` (page rendering and thumbnails on the main thread),
`split-plan.ts` (page-group planning), `page-sizes.ts` (paper sizes, grid
layout) and `engine.ts` (worker pool, cached `pdfInfo`). Tools that combine
files implement `processBatch` on their engine.

## Image pipeline

`src/lib/image/` holds the codec layer: `decode.ts` (JPEG/PNG/WebP/AVIF/HEIC/
GIF/BMP/TIFF/ICO), `encode.ts` (JPEG/PNG/WebP/AVIF/GIF/BMP/TIFF/ICO),
`resample.ts` (pica), `metadata.ts` (EXIF/DPI/strip/pad), `target-size.ts`
(KB search) and `pipeline.ts` (the job runner). `engine.ts` is the main-thread
entry used by tools; `image.worker.ts` runs everything off the UI thread.
