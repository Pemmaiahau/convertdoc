# Build Prompt — "PixelFit" Image & PDF Toolkit (Cloudflare-hosted)

> Paste everything below the line into Claude Code, started in an empty folder (e.g. `C:\aipems\image_resize`).
> "PixelFit" is a placeholder name. Replace it with your own name everywhere.

---

You are building a production-quality, mobile-first web app called **PixelFit**: a fast, private, professional image and PDF toolkit that matches paid sites like iLovePDF, iLoveIMG, Smallpdf and TinyPNG. It will be deployed on the **Cloudflare FREE plan** (Workers Static Assets / Pages plus a small free-tier Worker). **Hard constraints: no paid Cloudflare features (no Containers, no paid Workers plan) and no paid third-party APIs.** Every feature must run in the browser or on free infrastructure.

Free-plan limits you must design around:
- Each static asset must be ≤ 25 MiB, and a site can have at most 20,000 files.
- Workers allow 100k requests/day and about 10 ms of CPU time per request. Use Workers only for light jobs such as the URL-fetch proxy, never for image or PDF processing.
- Any large model or WASM file over 25 MiB must load from a public CDN (jsDelivr/unpkg/Hugging Face), not from our own assets.

Work in **phases** (listed at the end). After each phase: run the build, run the tests, give me a short summary of what works, then stop and wait for me to say "continue". Ask me questions only for decisions that really block you. For everything else, pick a sensible default and write it down in `DECISIONS.md`.

## 1. Core principles (non-negotiable)

1. **Process on the user's device by default.** Files are handled in the browser (Canvas, WebAssembly, Web Workers) and are never uploaded. Show "Your files never leave your device" as a trust badge on every tool. No tool uploads user files to any server.
2. **Works well on phone, tablet and laptop.** Design for 360px wide first, then scale up to 768px and 1280px or more. Use touch-friendly targets (44px or larger), a bottom action bar on mobile, and no horizontal scroll. Test iOS Safari quirks: HEIC photos from the camera, the `accept` attribute, memory limits on large canvases, and downloads through the Share sheet.
3. **Fast.** Heavy work runs in Web Workers so the UI never freezes. Load each tool's WASM codecs lazily, only when that tool opens. Lighthouse mobile score must be ≥ 90 for Performance, Accessibility, Best Practices and SEO.
4. **Accessible.** Meet WCAG 2.2 AA. Everything works with the keyboard, has proper labels and focus states, and announces progress to screen readers.
5. **One page per tool.** Each tool has its own URL and SEO page (title, meta description, FAQ section, JSON-LD), for example `/resize-image`, `/compress-image`, `/jpg-to-pdf`, `/split-pdf`, `/word-to-pdf`.

## 2. Tech stack (use these unless you have a strong reason not to; record any change in DECISIONS.md)

- **Astro** (static output, so each tool page is prerendered for SEO) with **React + TypeScript** islands for the interactive tools.
- **Tailwind CSS** with a design-token theme, plus light, dark and system modes.
- **Comlink** to talk to Web Workers.
- Images:
  - `pica` for high-quality resampling (Lanczos).
  - `@jsquash/*` codecs: mozjpeg, oxipng, webp, avif.
  - `heic2any` or `libheif-js` to decode HEIC/HEIF.
  - `utif` for TIFF.
  - Native decode for BMP, GIF and ICO, plus an ICO encoder.
  - `exifr` to read EXIF data.
- PDF:
  - `pdf-lib` to split, merge, rotate, reorder, add watermarks, page numbers and metadata.
  - `pdfjs-dist` to render page thumbnails and do PDF→image.
  - `jspdf` only if pdf-lib cannot do something.
  - For PDF password protect/unlock, use `qpdf` compiled to WASM (e.g. `@neslinesli93/qpdf-wasm`). It must run in the browser; there is no server fallback.
- Office documents (all in the browser):
  - `docx-preview` to render Word files.
  - `docx` (npm) to write .docx files.
  - `SheetJS` (`xlsx`, community edition) to read Excel files.
  - `JSZip` to unpack PPTX files.
- ZIP download: `fflate` (streaming).
- Testing: **Vitest** for unit tests and **Playwright** for end-to-end tests, run on the projects Desktop Chrome, iPhone 13 (WebKit), Pixel 7 and iPad.
- Deploy: `wrangler` with a `wrangler.toml`, plus a GitHub Actions workflow that deploys to Cloudflare on every push to `main` and creates a preview deploy for each PR.

## 3. Shared UX features (every tool gets these)

- Add files by drag-and-drop, file picker, **paste from clipboard (Ctrl+V)**, camera capture on mobile, and a "Load from URL" option (fetched through a small Worker proxy that blocks SSRF).
- **Batch processing** of many files at once, with a per-file progress bar, a cancel button, and retry on failure.
- A **before/after preview** with a comparison slider, showing original vs. new size in KB/MB and the % saved.
- Download options: one file at a time, **Download all as ZIP**, and the Web Share API on mobile ("Save to Photos").
- File naming pattern you can customise, e.g. `{name}_{width}x{height}`.
- Settings are remembered between visits (localStorage); "Reset to defaults" clears them.
- Undo/redo inside the editor tools (crop, rotate).
- Clear error messages for corrupted files, unsupported formats, files that are too large, and password-protected PDFs.
- Limits shown up front, e.g. "Up to 50 files / 200 MB per file". Check device memory and warn before large jobs.
- **PWA**: installable, works offline for all client-side tools, and opens shared files through the Share Target API on Android.
- Languages: set up i18n from day one. English first; also add **Hindi**, with room for more.
- Pages: Privacy Policy, Terms, About, Contact. Cookie consent only if analytics or ads need it.

## 4. Tools (feature list)

### A. Image tools (client-side)

1. **Resize Image**
   - Resize by **pixels**, by **percentage**, or by **physical size** in cm, mm or inches at a chosen **DPI** (72/96/150/300/600 or custom). DPI is written into the JPEG JFIF / PNG pHYs metadata.
   - Lock or unlock the aspect ratio. Fit modes: *contain (add padding)*, *cover (crop)*, *stretch*. Choose the padding colour, or transparent.
   - Option "Do not enlarge if smaller".
   - **Resize to a target file size**: e.g. "under 50 KB" or "between 20–50 KB". Use binary search over quality, then over dimensions if needed, to hit the target exactly.
   - Batch resize with one setting for every image or separate settings per image.
   - **Presets**:
     - Social media: Instagram post/story, Facebook cover, YouTube thumbnail, LinkedIn banner, X header, WhatsApp DP.
     - **Indian govt/exam forms**: passport photo 35×45 mm, PAN, Aadhaar, SSC, UPSC, IBPS, NEET/JEE photo and signature, with their usual KB limits and pixel sizes. Keep these presets in an editable JSON file and label them "verify with the official notification".
     - US/UK/Schengen visa photo.
     - Generic: A4 at 300 DPI, HD, Full HD, 4K.
2. **Compress Image**: lossy and lossless modes, a quality slider, target size in KB, and output to MozJPEG / OxiPNG / WebP / AVIF.
3. **Convert Image**: any input to any output.
   - Inputs: JPG, JPEG, PNG, WebP, AVIF, HEIC/HEIF, GIF (first frame or all frames), BMP, TIFF (multi-page), SVG, ICO.
   - Outputs: JPG, PNG, WebP, AVIF, GIF, BMP, TIFF, ICO (multi-size favicon pack).
   - When the output can't keep transparency (e.g. JPG), let the user pick the background colour that replaces it.
4. **Crop Image**: free crop or fixed ratio (1:1, 4:5, 16:9, passport). Pinch-zoom on mobile.
5. **Rotate / Flip**, plus **auto-fix orientation using EXIF**.
6. **Remove or view EXIF/GPS metadata** (privacy).
7. **Image → PDF**
   - Choose page size: A4, Letter, Legal, or the image's own size. Choose portrait, landscape or auto orientation.
   - Margins, fit/fill, and drag to reorder images.
   - Option for one image per page or several per page (grid).
   - Compress images inside the PDF.
8. *(Nice-to-have, later phase)*:
   - Add watermark (text or image).
   - Add a border.
   - Make a passport-photo print sheet (several copies on a 4×6 in / A4 page).
   - Background removal using an on-device ONNX model (`@imgly/background-removal`), labelled as an "AI" tool. The model is larger than the 25 MiB asset limit, so load it from its public CDN, not from our own assets.

### B. PDF tools (client-side)

1. **Split PDF**
   - Modes: by page range (e.g. `1-3,5,8-10`), **every page into its own file**, every N pages, extract only the selected pages (click the thumbnails), or split by file size.
   - Output is separate PDFs or a ZIP.
2. **Merge PDF**: drag to reorder files and pages, and mix images into the merged PDF.
3. **Organise PDF**: page thumbnail grid where you can reorder, rotate, delete, duplicate and insert blank pages.
4. **PDF → JPG/PNG**: choose the DPI, every page or selected pages, output as a ZIP. Also offer "extract embedded images".
5. **Compress PDF**: Low/Medium/High presets that downsample images by re-rendering them. Show the honest result size, and keep the original file if compressing doesn't make it smaller.
6. **Rotate PDF**, **Add page numbers**, **Add watermark**, **Edit metadata**, **Flatten forms**.
7. **Protect PDF** (password) and **Unlock PDF** (when the user knows the password).
8. *(Later phase)*: **Sign PDF** (draw, type or upload a signature, then place it on the page), **Fill PDF forms**, **Redact**.

### C. Office ↔ PDF conversion (free only; Phase 5)

Everything here runs in the browser. Build it behind a `ConverterEngine` interface so that a server engine could be added later without touching the UI. Do **not** build any server engine now.

- **Word → PDF** (.docx):
  1. Render the document with `docx-preview`. It keeps fonts, tables, images, headers/footers and page breaks.
  2. Offer two output paths, with **Vector** as the recommended default:
     - **Vector PDF:** open a print view with correct `@page` size and margins, then call `window.print()` so the user picks "Save as PDF". The text stays real, selectable text and the file stays small. Show a short how-to for "Save as PDF" on desktop, Android and iOS.
     - **Direct download:** render each page with `html2canvas`, then build the PDF with pdf-lib. One click, but the pages are images. Use 2× scale and JPEG compression to keep size reasonable.
  3. Older .doc, .odt and .rtf files: show a friendly message explaining how to save the file as .docx first, in Word, Google Docs or LibreOffice.
- **Excel → PDF** (.xlsx, .csv): render each sheet as an HTML table with SheetJS, then use the same print / direct-download paths. Include options to fit the sheet to page width and choose landscape.
- **PowerPoint → PDF** (.pptx): basic support. Pull slide images and text out with JSZip and lay out one slide per page. Label it **"beta – simple layouts"**.
- **PDF → Word** (.docx): extract text with its positions using `pdfjs-dist`, group the text into paragraphs, and write the file with the `docx` library. Also offer an "image-based" mode where each page is placed as an image in the docx, for an exact look. Label it **beta**.
- **Scanned PDF / image → editable text (OCR)**, optional: `tesseract.js`, with English and Hindi language packs loaded from a CDN.
- Label every tool honestly: "Best for typical documents. Complex layouts may differ slightly."
- Before reading any Office file, check its type by magic bytes (not just the extension). Cap Office files at 25 MB, and show a clear error for password-protected or corrupted files.

## 5. Architecture requirements

- Folder structure:
  - `src/tools/<tool-name>/`: UI, worker and tests for each tool.
  - `src/lib/`: shared codecs, file I/O and ZIP helpers.
  - `src/components/`: design system.
  - `worker/`: Cloudflare Worker for the API routes.
- A **tool registry** (one TypeScript config file) drives the navigation, the homepage grid, the routes, the SEO metadata and the sitemap. Adding a new tool should be about one file plus one folder.
- Security headers via `_headers` or the Worker:
  - A strict CSP that allows `wasm-unsafe-eval` for the WASM codecs.
  - COOP/COEP, but only if threads/SharedArrayBuffer are needed. Check that this doesn't break anything else.
  - Also HSTS, Referrer-Policy and Permissions-Policy.
- Analytics: Cloudflare Web Analytics, which is cookieless. No third-party trackers by default.
- Monetisation hooks (off by default): ad slots and a "Pro" flag for higher limits. Don't build payments now, but keep the code ready for it.
- Keep each tool's JS bundle small. Check bundle sizes in CI.

## 6. Quality gates

- Unit tests for the size math: px ↔ cm/mm/in at a given DPI, the target-KB search, page-range parsing, and filename patterns.
- Playwright tests for every tool on all 4 device projects, using small sample files in `tests/fixtures/`. Include HEIC, multi-page TIFF, transparent PNG, a 100-page PDF, a password-protected PDF and a corrupted file.
- Accessibility check with `@axe-core/playwright` on every page.
- Lighthouse CI budget (≥ 90 mobile).
- `npm run build`, `npm test` and `npx playwright test` must all pass before you report a phase as done.

## 7. Phases

1. **Foundation**: Astro, React, Tailwind, design system, layout (header, mobile bottom nav, footer), tool registry, homepage grid, the shared file drop/queue/progress/download/ZIP components, the Worker plumbing, light/dark theme, i18n skeleton, and the CI deploy to Cloudflare.
2. **Image core**: Resize (including target KB, DPI, physical units and presets), Compress, Convert (all formats including HEIC/TIFF), Crop, Rotate/Flip, EXIF.
3. **PDF core**: Image→PDF, Split, Merge, Organise, PDF→JPG, Rotate, Page numbers, Watermark, Compress PDF.
4. **Polish**: PWA/offline, Share Target, SEO pages with FAQs plus sitemap and robots, Hindi translation, Lighthouse/accessibility fixes, Privacy/Terms pages.
5. **Office tools (in the browser)**: Word/Excel/PPT→PDF and PDF→Word, plus OCR.
6. **Extras**: Sign PDF, form fill, watermark images, passport photo print sheet, background removal.

At the end, write a `README.md` that covers:
- running locally;
- environment variables and secrets;
- deploying with `wrangler deploy`;
- connecting a custom domain in Cloudflare;
- how to add a new tool or preset.

Start with Phase 1 now.
