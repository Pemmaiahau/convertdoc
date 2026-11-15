import { describe, expect, it } from 'vitest';
import { dedupeNames, renderFilename, sanitizeFilename, splitName } from '@/lib/filename';

describe('splitName', () => {
  it('splits base and extension', () => {
    expect(splitName('photo.JPG')).toEqual({ base: 'photo', ext: 'jpg' });
    expect(splitName('my.photo.final.png')).toEqual({ base: 'my.photo.final', ext: 'png' });
    expect(splitName('noext')).toEqual({ base: 'noext', ext: '' });
    expect(splitName('.hidden')).toEqual({ base: '.hidden', ext: '' });
    expect(splitName('trailing.')).toEqual({ base: 'trailing.', ext: '' });
  });
});

describe('renderFilename', () => {
  it('renders the default pattern', () => {
    expect(renderFilename('{name}', { name: 'photo', ext: 'jpg' })).toBe('photo.jpg');
  });
  it('renders dimensions and index', () => {
    expect(renderFilename('{name}_{width}x{height}', { name: 'photo', ext: 'webp', width: 800, height: 600 })).toBe('photo_800x600.webp');
    expect(renderFilename('{index}-{name}', { name: 'a', ext: 'png', index: 3 })).toBe('3-a.png');
  });
  it('drops unknown or missing placeholders cleanly', () => {
    expect(renderFilename('{name}_{width}x{height}', { name: 'photo', ext: 'jpg' })).toBe('photo_x.jpg');
    expect(renderFilename('{name}_{nope}', { name: 'photo', ext: 'jpg' })).toBe('photo.jpg');
    expect(renderFilename('{nope}', { name: 'photo', ext: 'jpg' })).toBe('photo.jpg');
  });
  it('includes a date stamp', () => {
    const out = renderFilename('{name}-{date}', { name: 'x', ext: 'pdf' });
    expect(out).toMatch(/^x-\d{8}\.pdf$/);
  });
  it('sanitises illegal characters', () => {
    expect(renderFilename('{name}', { name: 'a/b\\c:d*e?f"g<h>i|j', ext: 'png' })).toBe('a_b_c_d_e_f_g_h_i_j.png');
  });
  it('falls back to the pattern without extension', () => {
    expect(renderFilename('{name}', { name: 'file', ext: '' })).toBe('file');
  });
});

describe('sanitizeFilename', () => {
  it('trims dots and spaces', () => {
    expect(sanitizeFilename('  .hidden.  ')).toBe('hidden');
    expect(sanitizeFilename('')).toBe('file');
    expect(sanitizeFilename('x'.repeat(300))).toHaveLength(180);
  });
});

describe('dedupeNames', () => {
  it('appends counters for duplicates', () => {
    expect(dedupeNames(['a.jpg', 'a.jpg', 'b.jpg', 'a.jpg'])).toEqual(['a.jpg', 'a (1).jpg', 'b.jpg', 'a (2).jpg']);
    expect(dedupeNames(['x', 'x'])).toEqual(['x', 'x (1)']);
  });
});
