import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = fileURLToPath(new URL('./src/', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/(.*)$/, replacement: `${src}$1` },
      { find: /^@lib\/(.*)$/, replacement: `${src}lib/$1` },
      { find: /^@components\/(.*)$/, replacement: `${src}components/$1` },
      { find: /^@tools\/(.*)$/, replacement: `${src}tools/$1` },
      { find: /^@i18n\/(.*)$/, replacement: `${src}i18n/$1` },
    ],
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts', 'tests/unit/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', 'dist', 'tests/e2e/**'],
    environment: 'node',
  },
});
