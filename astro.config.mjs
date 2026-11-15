// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const SITE = process.env.PUBLIC_SITE_URL || 'https://pixelfit.pages.dev';

// https://astro.build/config
export default defineConfig({
  site: SITE,
  output: 'static',
  trailingSlash: 'never',
  build: {
    // `resize-image.html` instead of `resize-image/index.html` so Cloudflare serves
    // the clean `/resize-image` URL without a trailing-slash redirect.
    format: 'file',
    // Never inline CSS: keeps the CSP strict without per-page style hashes.
    inlineStylesheets: 'never',
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'hi'],
    routing: {
      prefixDefaultLocale: false,
      redirectToDefaultLocale: false,
    },
  },
  integrations: [
    react(),
    sitemap({
      filter: (page) => !/\/(share|offline|404)$/.test(page.replace(/\/$/, '')),
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en', hi: 'hi' },
      },
    }),
  ],
  security: {
    csp: {
      algorithm: 'SHA-256',
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "connect-src 'self' blob: data: https://cdn.jsdelivr.net https://unpkg.com https://huggingface.co https://cdn-lfs.huggingface.co https://cdn-lfs-us-1.huggingface.co https://static.cloudflareinsights.com https://cloudflareinsights.com https://tessdata.projectnaptha.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      scriptDirective: {
        // 'wasm-unsafe-eval' is required for the WebAssembly codecs.
        resources: [
          "'self'",
          "'wasm-unsafe-eval'",
          'https://cdn.jsdelivr.net',
          'https://unpkg.com',
          'https://static.cloudflareinsights.com',
        ],
      },
      styleDirective: {
        // React islands set `style=""` attributes (progress widths, crop boxes).
        resources: ["'self'", { resource: "'unsafe-inline'", kind: 'attribute' }],
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: [
        // Background removal runs on the CPU (WASM) backend and loads the ONNX
        // runtime from img.ly's CDN via env.wasm.wasmPaths. Use the
        // non-bundled build so Vite does not emit the 24 MB WebGPU runtime.
        { find: /^onnxruntime-web(\/webgpu)?$/, replacement: fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort.wasm.min.mjs', import.meta.url)) },
      ],
    },
    build: {
      // Never inline hoisted <script>s into the HTML: everything stays external
      // so the CSP can rely on 'self' plus the few hashes Astro computes.
      assetsInlineLimit: 0,
    },
    worker: {
      format: 'es',
    },
  },
});
