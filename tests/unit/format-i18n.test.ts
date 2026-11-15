import { describe, expect, it } from 'vitest';
import { formatBytes, percentChange } from '@/lib/format';
import { getDictionary, getLocaleFromPath, interpolate, localePath, switchLocalePath } from '@/i18n';
import { sniffBytes } from '@/lib/files/sniff';
import { tools, toolMap } from '@/tools/registry';
import { ICONS } from '@/components/icons';
import { toolsHi } from '@/i18n/tools.hi';

describe('formatBytes', () => {
  it('formats units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(49.6 * 1024)).toBe('49.6 KB');
    expect(formatBytes(200 * 1024 * 1024, 0)).toBe('200 MB');
    expect(formatBytes(1.5 * 1024 ** 3)).toBe('1.5 GB');
  });
  it('computes percentage change', () => {
    expect(percentChange(100, 50)).toBe(-50);
    expect(percentChange(100, 125)).toBe(25);
    expect(percentChange(0, 10)).toBe(0);
  });
});

describe('i18n', () => {
  it('interpolates placeholders', () => {
    expect(interpolate('Up to {maxFiles} files', { maxFiles: 50 })).toBe('Up to 50 files');
    expect(interpolate('{a}{b}', { a: 'x' })).toBe('x{b}');
  });
  it('falls back to English for missing Hindi keys', () => {
    const hi = getDictionary('hi');
    const en = getDictionary('en');
    expect(hi.files.dropTitle).not.toBe(en.files.dropTitle);
    expect(hi.files.zipName).toBe(en.files.zipName); // not translated
    expect(hi.home.why).toHaveLength(4);
  });
  it('builds locale paths', () => {
    expect(localePath('en', '/')).toBe('/');
    expect(localePath('en', '/resize-image')).toBe('/resize-image');
    expect(localePath('hi', '/')).toBe('/hi');
    expect(localePath('hi', '/resize-image')).toBe('/hi/resize-image');
    expect(switchLocalePath('/hi/resize-image', 'en')).toBe('/resize-image');
    expect(switchLocalePath('/resize-image', 'hi')).toBe('/hi/resize-image');
    expect(getLocaleFromPath('/hi/x')).toBe('hi');
    expect(getLocaleFromPath('/x')).toBe('en');
  });
});

describe('sniffBytes', () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  it('detects common formats', () => {
    expect(sniffBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffBytes(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffBytes(new TextEncoder().encode('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffBytes(new TextEncoder().encode('GIF89a'))).toBe('image/gif');
    expect(sniffBytes(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffBytes(bytes(0x49, 0x49, 0x2a, 0x00))).toBe('image/tiff');
    expect(sniffBytes(bytes(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63))).toBe('image/heic');
    expect(sniffBytes(bytes(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66))).toBe('image/avif');
    expect(sniffBytes(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('image/svg+xml');
    expect(sniffBytes(new TextEncoder().encode('PK\x03\x04....word/document.xml'), 'x.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(sniffBytes(new TextEncoder().encode('a,b,c\n1,2,3'), 'data.csv')).toBe('text/csv');
    expect(sniffBytes(bytes(1, 2, 3, 4), 'x.bin')).toBe('unknown');
  });
});

describe('tool registry', () => {
  it('has unique slugs and valid references', () => {
    const slugs = tools.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const t of tools) {
      expect(t.slug).toMatch(/^[a-z0-9-]+$/);
      expect(ICONS[t.icon], `icon ${t.icon} for ${t.slug}`).toBeDefined();
      for (const r of t.related) expect(toolMap.has(r), `${t.slug} → related ${r}`).toBe(true);
      expect(t.limits.maxFiles).toBeGreaterThan(0);
      expect(t.accept.ext.length).toBeGreaterThan(0);
      expect(t.multiFile || t.limits.maxFiles === 1).toBe(true);
      expect(t.faq.length, `${t.slug} needs at least 2 FAQs for the FAQPage schema`).toBeGreaterThanOrEqual(2);
      expect(t.howTo.length).toBeGreaterThanOrEqual(2);
      const hiCopy = toolsHi[t.slug];
      expect(hiCopy?.name, `${t.slug} needs a Hindi name`).toBeTruthy();
      expect(hiCopy?.tagline, `${t.slug} needs a Hindi tagline`).toBeTruthy();
    }
  });
  it('Hindi dictionary covers the share, PWA and page sections', () => {
    const hi = getDictionary('hi');
    const en = getDictionary('en');
    expect(hi.pwa.install).not.toBe(en.pwa.install);
    expect(hi.share.title).not.toBe(en.share.title);
    expect(hi.pages.privacy.sections.length).toBe(en.pages.privacy.sections.length);
    expect(hi.pages.terms.sections[0]!.h).not.toBe(en.pages.terms.sections[0]!.h);
  });
});
