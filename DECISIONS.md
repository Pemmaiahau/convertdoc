# Decisions

Defaults chosen without asking, with the reasoning. Newest at the bottom.

## Phase 1 — Foundation

1. **Astro 7 + React 19 + Tailwind 4.** The spec asked for Astro/React/Tailwind; the
   current majors are Astro 7, Vite 8 and Tailwind 4. Tailwind 4 is configured
   CSS-first (`@theme` in `src/styles/global.css`) through `@tailwindcss/vite`;
   the old `@astrojs/tailwind` integration is deprecated and not used.
2. **TypeScript 5.9, not 7.** TypeScript 7 (the native port) is published, but
   `astro check` and the editor tooling are still validated against 5.x.
3. **Clean URLs via `build.format: 'file'` and `trailingSlash: 'never'`.** Pages
   build to `resize-image.html`, which Cloudflare's asset router serves at
   `/resize-image`, so canonical URLs match the spec without a trailing-slash
   redirect.
4. **i18n layout.** English is unprefixed (`/resize-image`); Hindi lives under
   `/hi/...`. Route files are thin wrappers (`src/pages/[tool].astro`,
   `src/pages/hi/[tool].astro`) around shared page components. UI strings live
   in `src/i18n/en.ts` (source of truth) and `src/i18n/hi.ts` (partial with
   deep fallback to English). Tool copy (name/tagline/description/FAQ) is English
   in the registry and overridden per locale in `src/i18n/tools.<locale>.ts`.
5. **Content Security Policy.** Astro 7's built-in `security.csp` emits a per-page
   `<meta http-equiv="Content-Security-Policy">` with SHA-256 hashes for the one
   inline script (theme bootstrap). `script-src` is `'self' 'wasm-unsafe-eval'`
   plus the CDNs that later phases need for >25 MiB models (jsDelivr, unpkg,
   Hugging Face) and Cloudflare Web Analytics. `style-src-attr 'unsafe-inline'`
   is allowed because React islands set `style=""` for progress bars, crop boxes
   and the comparison slider; stylesheets stay strict and are never inlined
   (`inlineStylesheets: 'never'`, `assetsInlineLimit: 0`). The remaining
   headers (HSTS, Referrer-Policy, Permissions-Policy, X-Frame-Options,
   nosniff, immutable caching) are in `public/_headers`. `frame-ancestors`
   is not in the meta CSP because browsers ignore it there; `X-Frame-Options:
   DENY` in `_headers` provides the clickjacking protection instead.
6. **No COEP (cross-origin isolation).** None of the planned codecs need
   SharedArrayBuffer (single-threaded WASM builds of pica, jSquash, qpdf, pdf.js).
   COEP would also break loading models from a CDN without CORP headers. Only
   COOP `same-origin` is set.
7. **Worker scope.** The Cloudflare Worker (`worker/index.ts`) handles only
   `/api/*` thanks to `run_worker_first = ["/api/*"]`; static assets are served
   by the asset layer and do not count against Worker requests. The URL proxy
   validates the URL (scheme, credentials, numeric host forms, private IPv4/IPv6
   ranges, internal TLDs, allowed ports), resolves the hostname through
   Cloudflare DoH and rejects private answers (DNS-rebinding guard), follows at
   most 3 redirects re-validating each hop, enforces a content-type allowlist and
   a streaming 50 MB cap, and never stores the file. No rate limiting beyond
   Cloudflare's defaults for now.
8. **Worker has its own `tsconfig`.** Browser `DOM` and `@cloudflare/workers-types`
   globals conflict (`Request`, `Response`), so `worker/` is type-checked with
   `tsc -p worker/tsconfig.json` and excluded from `astro check`.
9. **State.** `zustand` for the file queue (tiny, no provider). Settings persist
   under `localStorage` keys prefixed `pf:`; the hook loads stored values after
   hydration to avoid SSR mismatches. Theme mode is `pf-theme`.
10. **Pass-through engine in Phase 1.** Every tool page renders the shared
    `ToolShell`; tools without a real engine run a Comlink Web Worker that
    streams the file back unchanged. This lets the whole pipeline (validation,
    queue, progress, cancel/retry, before/after, ZIP, share, naming, settings)
    be exercised end-to-end now, and real engines plug in via
    `src/tools/loaders.ts`. "Coming soon" tools show an info banner.
11. **Tool loader map is separate from the registry.** `src/tools/loaders.ts`
    maps slug → dynamic import so the React island does not bundle the (large,
    text-heavy) registry and Vite can split each tool into its own chunk.
12. **Magic-byte sniffing before anything else.** `src/lib/files/sniff.ts`
    detects JPEG/PNG/GIF/WebP/AVIF/HEIC/BMP/TIFF/ICO/PDF/OOXML/SVG/CSV from
    bytes; extensions and declared MIME types are only trusted for text formats.
    Encrypted PDFs are detected by `/Encrypt` in the trailer tail.
13. **Memory guard.** `navigator.deviceMemory` (Chromium only) → 25 % of RAM,
    clamped 256 MB–2 GB; unknown devices (Safari/Firefox) get 512 MB. Worker
    concurrency is `min(4, cores/2, GiB)`.
14. **Icons are an inline SVG path map** (`src/components/icons.ts`) shared by
    Astro and React, instead of shipping an icon library in the critical path.
    `lucide-react` stays installed for tool UIs that need many icons later.
15. **Bundle budgets (gzip)**: shared chunk ≤ 90 KB, tool chunk ≤ 400 KB,
    per-page JS ≤ 180 KB, CSS ≤ 40 KB (`scripts/check-bundle-size.mjs`).
16. **Fixtures are generated** (`scripts/make-fixtures.mjs`) rather than
    committed binaries: PNG (opaque, transparent, 1200×900 @300 DPI), tiny
    JPEG/GIF/BMP/SVG, 3-page and 100-page PDFs, an encrypted-PDF stub, a
    corrupted JPEG, an empty file and a text file. HEIC and multi-page TIFF
    fixtures arrive with the image-core phase, produced by the real encoders.
17. **PNG icons / OG image are rendered from `favicon.svg`** with Playwright's
    Chromium (`npm run icons`) to avoid adding an image library.
18. **Deploy flow.** `wrangler deploy` on push to `main`; pull requests upload a
    Worker *version* (`wrangler versions upload`) which gives a free preview URL,
    posted as a PR comment. Secrets: `CLOUDFLARE_API_TOKEN`,
    `CLOUDFLARE_ACCOUNT_ID`; optional repo variables `PUBLIC_SITE_URL`,
    `PUBLIC_CF_ANALYTICS_TOKEN`.
19. **Repository.** `C:\aipems` is already a git repository; this project is
    intended to live in its own repository (same pattern as the astrology app)
    so the GitHub Actions workflows apply to it. No commit was made in Phase 1.
20. **Legal page copy** (Privacy/Terms/About) is English in both locales for
    now, with translated titles and summaries; full Hindi copy is a Phase 4 item.
21. **Lighthouse CI runs against `astro preview`, not LHCI's static server.** The
    static server cannot map clean URLs (`/resize-image`) to `resize-image.html`,
    so `lighthouserc.json` uses `startServerCommand`. Locally, set `CHROME_PATH`
    to Playwright's Chromium if Chrome is not installed.
22. **`upgrade-insecure-requests` is not in the CSP.** WebKit applies it to
    `http://localhost`, which broke every e2e test on the iPhone/iPad projects.
    HSTS in `_headers` covers production.
23. **Unknown bytes are always rejected.** If magic-byte sniffing finds nothing,
    the file is reported as corrupted (matching extension/MIME) or unsupported;
    extensions are never trusted on their own.
24. **E2E tests wait for island hydration** (`astro-island[ssr]` gone) before
    interacting, because WebKit could otherwise fill inputs before React attached
    its handlers.

## Phase 2 — Image core

25. **One worker, one job description.** All six image tools build an
    `ImageJob` (orient → rotate/flip → crop → resize → encode, optional
    target-size search) and hand it to `src/lib/image/image.worker.ts` through
    Comlink. The worker lazy-imports each codec on first use, so a tool page
    loads only the WASM it actually needs.
26. **WASM loading via `?url` + `locateFile`.** The jSquash Emscripten glue
    computes wasm paths at runtime, which Vite cannot trace. Every `.wasm` is
    imported with `?url` (hashed, cached, ≤ 3.5 MB each, well under the 25 MiB
    cap) and passed to the codec's `init({ locateFile })`.
27. **Single-threaded codec builds only.** No COEP means no SharedArrayBuffer,
    so the single-thread AVIF encoder and OxiPNG are used; WebP picks the SIMD
    build when the browser supports it.
28. **Decoding is deterministic, not canvas-based.** JPEG/PNG/WebP/AVIF decode
    through jSquash, HEIC through libheif (self-contained ESM bundle, ~700 KB
    gz, loaded only for HEIC), GIF through gifuct-js (frames composited with
    disposal handling), TIFF through utif, BMP/ICO through small in-house
    parsers. Only SVG is rasterised on the main thread (needs the DOM) and
    sent to the worker as pixels, rendered directly at the output size.
29. **EXIF orientation is applied by us**, from exifr's orientation read, so
    "auto-fix orientation" can be toggled per tool. libheif applies HEIC
    transforms itself.
30. **Output containers are rebuilt from pixels** (metadata stripped by
    construction). "Keep metadata" copies the EXIF APP1 for JPEG→JPEG with
    the orientation tag reset to 1. The EXIF tool strips JPEG/PNG/WebP
    losslessly by rewriting the container; other formats are re-encoded.
31. **Target size = binary search on quality, then dimension scaling** by
    √(target/actual)×0.92 per round, max 8 rounds. For a *minimum* size the
    search allows quality 100 and, if still short, pads JPEG (COM segment) or
    PNG (tEXt chunk) with inert bytes, which is what "20–50 KB" exam portals
    accept. The result note states when padding happened.
32. **Compress never returns a bigger file** when the format is kept; the
    original is handed back with a note.
33. **Resize presets are JSON** (`src/tools/resize-image/presets.json`) with
    px or mm+DPI sizes, min/max KB, fit and format. Indian exam/government and
    visa groups carry `verify: true` and the UI prints the "verify with the
    official notification" warning.
34. **Per-image resize settings** are stored as `perItem[queueItemId]` in the
    tool options; everything else applies to the batch.
35. **Fixtures**: `photo.jpg`/`exif.jpg` (640×480, EXIF orientation 6 + GPS,
    rendered with Playwright's Chromium), `multipage.tiff` (hand-written
    2-page RGBA), and `sample.heic` downloaded once from the libheif project.
36. **Bundle budget** gained a `heavyCodec` class (8 MB gz) for the libheif
    bundle; all other tool chunks stay under 400 KB gz. Page JS is unchanged
    because codecs load on demand.

## Phase 3 — PDF core

37. **pdf-lib in a worker for structure, pdf.js on the main thread for pixels.**
    Split/merge/organise/rotate/numbers/watermark/metadata/compress/extract run
    in `src/lib/pdf/pdf.worker.ts`. pdf.js (which already parses in its own
    worker) renders thumbnails and PDF→image on the main thread because it
    needs a canvas; pages are rendered one at a time and released.
38. **Batch engines.** Merge and Image→PDF implement `processBatch`; the queue
    runs it once over all queued files and attaches the single output to the
    first item. Ordered tools (`ordered: true` in the registry) show move
    up/down controls and accept drag-and-drop reordering.
39. **Compress PDF re-encodes images in place** instead of rasterising pages:
    DCTDecode and 8-bit Flate (RGB/Gray, PNG predictors) image XObjects are
    decoded, downsampled per preset (Low 2000 px/q80, Medium 1400/q65, High
    900/q50), re-encoded with MozJPEG and swapped back into the same object, so
    text and vectors are untouched. Images with soft masks, CMYK or indexed
    colour are skipped. Uncompressed streams are deflated and object streams are
    enabled on save. If the result is not smaller, the original is returned.
40. **Password protection uses qpdf-wasm** (`--encrypt user owner 256` with
    print/modify/extract/annotate flags; `--password … --decrypt` to unlock).
    The 1.3 MB wasm is loaded only when those tools run. Passwords are held in
    module memory for the session and never written to localStorage; only the
    permission switches persist.
41. **Split by size** binary-searches the largest page run whose saved size fits
    the limit; a single oversized page is still emitted so no page is lost.
42. **Watermark images are kept in memory**, not in persisted options.
43. **Text uses the standard Helvetica fonts** (WinAnsi); non-Latin watermark or
    numbering text would need an embedded font and is deferred.
44. **Fixtures**: `images.pdf` (3 pages, one embedded JPEG) is generated with
    pdf-lib for compress/extract/metadata tests.

## Phase 4 — Polish

45. **Service worker is generated at build time** (`scripts/postbuild.mjs` from
    `src/sw/sw.template.js`), not hand-maintained: the precache list is every
    page URL plus every asset an HTML page references (CSS, islands, hoisted
    scripts, icons, manifest); everything else under `/_astro/` (codecs, WASM,
    tool chunks) is cached on first use. The version is a hash of both lists.
    Registration happens only in production builds.
46. **Offline strategy**: cache-first for hashed `/_astro/*`, network-first with
    cache fallback for HTML (then `/offline`), never cache `/api/*`. "Download
    all tools for offline" (About page, offline page) asks the worker to fetch
    the on-demand list with a progress channel instead of precaching ~16 MB on
    every first visit.
47. **Share Target** posts to `/share-target`; the worker stores the files in a
    `pf-share` cache and redirects to `/share`, where the user picks a tool for
    the file types received. The tool page reads `?shared=1`, pulls the files
    from the cache and clears it. The same handoff powers in-app routing.
48. **Install prompt** uses `beforeinstallprompt` when available (Chromium);
    other browsers get a manual hint. The footer shows a compact install button
    only when the prompt is available.
49. **Ad slots** (`AdSlot.astro`) render only with `PUBLIC_ADS_ENABLED=true` and
    reserve a fixed height to avoid layout shift; no third-party script ships.
50. **Legal/about copy lives in the dictionaries** as `sections` arrays so both
    languages render from the same components; Hindi copy is complete for
    About, Privacy, Terms, Contact, share and PWA strings, and every tool has a
    Hindi name and tagline plus full copy for the most used tools.
51. **Every tool has at least two FAQs** so the FAQPage JSON-LD is always valid;
    a unit test enforces it together with Hindi name/tagline coverage.
52. **`npm test` goes through `scripts/run-vitest.mjs`**, which re-enters the
    project through `cmd.exe` with an uppercase drive letter on Windows (see the
    vitest cwd issue found in Phase 3). CI on Linux runs vitest directly.
53. **robots.txt is generated at build** from `PUBLIC_SITE_URL`, excluding
    `/api/`, `/share` and `/offline`; the sitemap filter drops those pages too.

## Phase 5 — Office tools (browser only)

54. **`ConverterEngine` interface** (`src/lib/office/types.ts`) separates the
    tool UIs from the implementation. Only `browserEngine` exists; its
    `runsOn: 'browser'` field and the `supports()` matrix are where a server
    engine would plug in later. No server engine was built.
55. **Word → PDF vector path prints through a hidden iframe**, not a popup:
    docx-preview renders into an off-screen host, the generated styles and
    body are wrapped in a standalone document with `@page` rules, and
    `iframe.contentWindow.print()` is called. This avoids popup blockers and
    needs no user-activation timing. The HTML is also returned as a download
    fallback. The direct path rasterises each `section.docx` with html2canvas
    at the chosen scale and embeds JPEGs with pdf-lib.
56. **Excel → PDF** renders each sheet with SheetJS `sheet_to_html`; the direct
    path rasterises the sheet once and slices the canvas into A4 pages (fit to
    width scales the whole sheet). SheetJS 0.20.3 is installed from the
    vendor's CDN tarball because the npm `xlsx` package is frozen at 0.18.5.
57. **PowerPoint → PDF is a hand-written OOXML reader**: slide size, slide
    order, `p:sp` text boxes (position, size, bold, alignment) and `p:pic`
    pictures via JSZip + DOMParser, laid out with pdf-lib and Helvetica. Text
    is limited to WinAnsi characters; labelled beta.
58. **PDF → Word** groups pdf.js text items into lines and paragraphs with
    simple heading/centre detection (`text-layout.ts`, unit-tested) and writes
    with the `docx` library; image mode embeds rendered pages. Labelled beta.
59. **OCR** uses tesseract.js with its worker and LSTM WASM cores served from
    our origin (`public/vendor/tesseract`, copied by `scripts/copy-vendor.mjs`
    before dev/build, git-ignored) so the CSP stays strict; language data comes
    from tessdata.projectnaptha.com (added to connect-src). The worker is kept
    for the session and re-created when the language set changes.
60. **Office files are classified by magic bytes**: OOXML parts inside the ZIP,
    OLE containers split into "encrypted" (EncryptedPackage stream) vs legacy
    binary formats, ODF and RTF signatures. The tool shell shows the "save as
    .docx first" hint for legacy extensions.
61. **Office outputs expose `text`** on `ProcessOutput` so the OCR panel can show
    and copy recognised text without a second pass.

## Phase 6 — Extras

62. **Watermark and border live in the image pipeline** (`ImageJob.watermark`,
    `ImageJob.border`), applied after resizing, so any image tool can reuse
    them. Watermark sizes are relative (% of the photo) so mixed-size batches
    look consistent. Text is drawn with `OffscreenCanvas` in the worker; when
    a browser's workers lack it, the engine falls back to a page canvas
    (decode → watermark on the main thread → encode). Border is its own tool
    (`add-border`) because the spec lists it among the image extras.
63. **Passport sheet** crops with the shared crop editor locked to the photo
    standard's aspect ratio, resamples to the exact size at the print DPI,
    and tiles copies on 4×6 in, 5×7 in, A4 or Letter, choosing the sheet
    orientation that fits more photos, with optional 1 px cut lines. PDF
    output embeds the sheet at true physical size (print at 100%).
64. **Background removal runs in its own module worker** using
    @imgly/background-removal on the CPU (WASM) backend. The model and ONNX
    runtime come from img.ly's public CDN (too large for our 25 MiB assets)
    and are cached by the browser. The worker script is served without a page
    CSP, so the page policy stays strict (no `blob:` in script-src).
    `onnxruntime-web` (and `onnxruntime-web/webgpu`) are aliased to the
    non-bundled `ort.wasm.min.mjs` so Vite does not emit the unused 24 MB
    WebGPU WASM. Default model is `isnet_quint8` (~40 MB); `isnet_fp16` is
    offered as the high-quality option.
65. **Sign PDF** places a PNG signature (drawn, typed in a cursive system
    font, or uploaded) at positions stored relative to the *displayed* page,
    converted to PDF user space per page rotation by `displayBoxToUser`
    (unit-tested for 0/90/180/270). Signatures stay in memory unless the user
    opts in to remember one on the device. The UI states it is an image
    signature, not a certificate-based digital signature.
66. **Fill PDF form** reads AcroForm fields with pdf-lib (text, multiline,
    checkbox, radio, dropdown, list) and writes values with optional
    flattening. Field values are personal data and stay in memory only. The
    built-in Helvetica cannot encode non-Latin text; that case gets a clear
    message instead of a crash.
67. **`useOptionsSetter`** merges option patches against the latest state so
    an editor's initial value and a user's change in the same tick cannot
    overwrite each other (seen on WebKit in the passport tool).
68. **The bundle budget classifies chunks by usage**: chunks referenced from
    any HTML page get the strict 90 KB shared budget; lazily loaded tool
    chunks get the 400 KB tool budget, regardless of file name.
69. **Line endings**: a helper script had written CRLF into two source files;
    all text sources are LF again. Add a `.gitattributes` with
    `* text=auto eol=lf` once this folder has its own repository.

## Edit PDF

- **Replaced text is deleted from the page content stream** (`src/lib/pdf/content-text.ts`),
  glyph by glyph, with the advance preserved so neighbours do not move. Text inside form
  XObjects or undecodable streams is painted over instead, and the result note says so.
- **Editing is line by line**; paragraphs do not re-wrap.
- **Fonts:** three standard PDF fonts, a few bundled OFL fonts (WOFF unwrapped to
  TrueType before embedding, no subsetting) and user uploads.
- **Text a font cannot encode** (Hindi, the rupee sign, emoji) is drawn by the browser
  and embedded as an image, so it looks right but is not selectable.
