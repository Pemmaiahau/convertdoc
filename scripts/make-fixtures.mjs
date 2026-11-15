/**
 * Generates small deterministic test fixtures into tests/fixtures/ without
 * external dependencies: PNGs (opaque + transparent), a tiny JPEG, a GIF, a
 * BMP, a 1-page and a 100-page PDF, a "password-protected" PDF stub (has an
 * /Encrypt entry so validation rejects it), a corrupted file and an SVG.
 * HEIC and multi-page TIFF are added by the image-core phase from real
 * encoders.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const OUT = new URL('../tests/fixtures/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(OUT, { recursive: true });

/* ---------- PNG ---------- */
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(width, height, pixel, { alpha = false, dpi } = {}) {
  const bpp = alpha ? 4 : 3;
  const raw = Buffer.alloc((width * bpp + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * bpp + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (width * bpp + 1) + 1 + x * bpp;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      if (alpha) raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  const chunks = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (dpi) {
    const phys = Buffer.alloc(9);
    const ppm = Math.round(dpi / 0.0254);
    phys.writeUInt32BE(ppm, 0);
    phys.writeUInt32BE(ppm, 4);
    phys[8] = 1;
    chunks.push(chunk('pHYs', phys));
  }
  chunks.push(chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

writeFileSync(
  join(OUT, 'sample.png'),
  png(64, 48, (x, y) => [x * 4, y * 5, 128, 255], { dpi: 96 }),
);
writeFileSync(
  join(OUT, 'transparent.png'),
  png(64, 64, (x, y) => [220, 40, 40, x < 32 ? 255 : y < 32 ? 128 : 0], { alpha: true }),
);
writeFileSync(
  join(OUT, 'large.png'),
  png(1200, 900, (x, y) => [(x * 255) / 1200, (y * 255) / 900, ((x + y) * 255) / 2100, 255], { dpi: 300 }),
);

/* ---------- JPEG (minimal valid baseline, 8x8 grey) ---------- */
// A tiny hand-assembled JPEG: SOI, APP0 JFIF, DQT, SOF0, DHT, SOS, EOI.
const jpegHex =
  'ffd8ffe000104a46494600010100004800480000' + // SOI + APP0 (JFIF, 72 DPI)
  'ffdb004300' + '10'.repeat(64) + // DQT: flat table
  'ffc0000b080008000801011100' + // SOF0: 8x8, 1 component
  'ffc4001f0000010501010101010100000000000000000102030405060708090a0b' + // DHT DC
  'ffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa' + // DHT AC
  'ffda0008010100003f00' + // SOS
  'd2cf20' + // entropy data (one DC diff, EOB)
  'ffd9';
writeFileSync(join(OUT, 'sample.jpg'), Buffer.from(jpegHex, 'hex'));

/* ---------- GIF (1x1, 2 colours) ---------- */
writeFileSync(
  join(OUT, 'sample.gif'),
  Buffer.from('47494638396101000100800000ff000000000021f90401000000002c00000000010001000002024401003b', 'hex'),
);

/* ---------- BMP (2x2, 24-bit) ---------- */
{
  const rowSize = Math.ceil((2 * 3) / 4) * 4;
  const pixels = Buffer.alloc(rowSize * 2);
  pixels.set([0, 0, 255, 0, 255, 0], 0);
  pixels.set([255, 0, 0, 255, 255, 255], rowSize);
  const header = Buffer.alloc(54);
  header.write('BM', 0);
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(2, 18);
  header.writeInt32LE(2, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(pixels.length, 34);
  header.writeInt32LE(2835, 38);
  header.writeInt32LE(2835, 42);
  writeFileSync(join(OUT, 'sample.bmp'), Buffer.concat([header, pixels]));
}

/* ---------- SVG ---------- */
writeFileSync(
  join(OUT, 'sample.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60" viewBox="0 0 100 60"><rect width="100" height="60" fill="#4f46e5"/><circle cx="50" cy="30" r="20" fill="#fff"/></svg>\n',
);

/* ---------- PDF ---------- */
function pdf(pageCount, { encrypted = false } = {}) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (let i = 1; i <= pageCount; i++) {
    const text = `BT /F1 24 Tf 72 720 Td (Page ${i} of ${pageCount}) Tj ET`;
    const content = add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    const page = add(
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    );
    pageIds.push(page);
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  let encryptRef = '';
  if (encrypted) {
    const enc = add('<< /Filter /Standard /V 1 /R 2 /Length 40 /P -1 /O <' + '00'.repeat(32) + '> /U <' + '00'.repeat(32) + '> >>');
    encryptRef = ` /Encrypt ${enc} 0 R`;
  }
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${encryptRef} /ID [<${'ab'.repeat(16)}> <${'ab'.repeat(16)}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
writeFileSync(join(OUT, 'sample.pdf'), pdf(3));
writeFileSync(join(OUT, 'hundred-pages.pdf'), pdf(100));
writeFileSync(join(OUT, 'protected.pdf'), pdf(2, { encrypted: true }));

/* ---------- Corrupted / unsupported ---------- */
writeFileSync(join(OUT, 'corrupted.jpg'), Buffer.from('this is not a jpeg at all, just text pretending to be one'));
writeFileSync(join(OUT, 'empty.png'), Buffer.alloc(0));
writeFileSync(join(OUT, 'notes.txt'), 'plain text file\n');

/* ---------- Multi-page TIFF (2 pages, uncompressed RGBA, little-endian) ---------- */
function tiff(pages, dpi = 72) {
  const parts = [];
  const header = Buffer.alloc(8);
  header.write('II', 0);
  header.writeUInt16LE(42, 2);
  let offset = 8;
  const ifdOffsets = [];
  const bodies = [];
  for (const { width, height, rgba } of pages) {
    const entries = [
      [256, 4, 1, width], [257, 4, 1, height], [258, 3, 4, [8, 8, 8, 8]], [259, 3, 1, 1], [262, 3, 1, 2],
      [273, 4, 1, 0], [277, 3, 1, 4], [278, 4, 1, height], [279, 4, 1, rgba.length], [282, 5, 1, [dpi, 1]],
      [283, 5, 1, [dpi, 1]], [284, 3, 1, 1], [296, 3, 1, 2], [338, 3, 1, 2],
    ];
    const ifdSize = 2 + entries.length * 12 + 4;
    const ifd = Buffer.alloc(ifdSize + 64);
    ifd.writeUInt16LE(entries.length, 0);
    const ifdStart = offset;
    const pixelStart = ifdStart + ifd.length;
    let extra = ifdSize;
    entries.forEach(([tag, type, count, value], i) => {
      const e = 2 + i * 12;
      ifd.writeUInt16LE(tag, e);
      ifd.writeUInt16LE(type, e + 2);
      ifd.writeUInt32LE(count, e + 4);
      if (tag === 273) ifd.writeUInt32LE(pixelStart, e + 8);
      else if (type === 5) { ifd.writeUInt32LE(ifdStart + extra, e + 8); ifd.writeUInt32LE(value[0], extra); ifd.writeUInt32LE(value[1], extra + 4); extra += 8; }
      else if (Array.isArray(value)) { ifd.writeUInt32LE(ifdStart + extra, e + 8); for (const v of value) { ifd.writeUInt16LE(v, extra); extra += 2; } }
      else if (type === 3) ifd.writeUInt16LE(value, e + 8);
      else ifd.writeUInt32LE(value, e + 8);
    });
    ifdOffsets.push(ifdStart);
    bodies.push({ ifd, rgba });
    offset = pixelStart + rgba.length;
  }
  bodies.forEach((b, i) => { b.ifd.writeUInt32LE(ifdOffsets[i + 1] ?? 0, 2 + 14 * 12); parts.push(b.ifd, Buffer.from(b.rgba)); });
  header.writeUInt32LE(ifdOffsets[0], 4);
  return Buffer.concat([header, ...parts]);
}
function rgbaPage(w, h, fn) {
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a] = fn(x, y); out.set([r, g, b, a], (y * w + x) * 4); }
  return out;
}
writeFileSync(join(OUT, 'multipage.tiff'), tiff([
  { width: 120, height: 80, rgba: rgbaPage(120, 80, (x) => [x * 2, 60, 200, 255]) },
  { width: 90, height: 60, rgba: rgbaPage(90, 60, (x, y) => [200, y * 4, x * 2, 255]) },
], 150));

/* ---------- Real JPEG photo with EXIF (orientation 6 + GPS), via Playwright Chromium ---------- */
function exifPayload({ orientation = 6, lat = 28.6139, lon = 77.209, make = 'PixelFit', model = 'Fixture Cam' } = {}) {
  // Little-endian TIFF: IFD0 (Make, Model, Orientation, GPS IFD pointer), GPS IFD (lat/lon)
  const enc = new TextEncoder();
  const makeB = Buffer.from(make + ' ');
  const modelB = Buffer.from(model + ' ');
  const ifd0Entries = 4;
  const gpsEntries = 4;
  const ifd0At = 8;
  const gpsAt = ifd0At + 2 + ifd0Entries * 12 + 4;
  let dataAt = gpsAt + 2 + gpsEntries * 12 + 4;
  const chunks = [];
  const buf = Buffer.alloc(dataAt + makeB.length + modelB.length + 48);
  buf.write('II', 0); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(ifd0At, 4);
  const entry = (at, tag, type, count, valueOrOffset) => { buf.writeUInt16LE(tag, at); buf.writeUInt16LE(type, at + 2); buf.writeUInt32LE(count, at + 4); buf.writeUInt32LE(valueOrOffset, at + 8); };
  buf.writeUInt16LE(ifd0Entries, ifd0At);
  let e = ifd0At + 2;
  entry(e, 0x010f, 2, makeB.length, dataAt); makeB.copy(buf, dataAt); dataAt += makeB.length; e += 12;
  entry(e, 0x0110, 2, modelB.length, dataAt); modelB.copy(buf, dataAt); dataAt += modelB.length; e += 12;
  buf.writeUInt16LE(0x0112, e); buf.writeUInt16LE(3, e + 2); buf.writeUInt32LE(1, e + 4); buf.writeUInt16LE(orientation, e + 8); e += 12;
  entry(e, 0x8825, 4, 1, gpsAt); e += 12;
  buf.writeUInt32LE(0, e);
  const rational3 = (deg) => { const d = Math.floor(deg); const m = Math.floor((deg - d) * 60); const s = Math.round(((deg - d) * 60 - m) * 60 * 100); return [[d, 1], [m, 1], [s, 100]]; };
  buf.writeUInt16LE(gpsEntries, gpsAt);
  let g = gpsAt + 2;
  buf.writeUInt16LE(1, g); buf.writeUInt16LE(2, g + 2); buf.writeUInt32LE(2, g + 4); buf.write(lat >= 0 ? 'N ' : 'S ', g + 8); g += 12;
  entry(g, 2, 5, 3, dataAt); for (const [n, d] of rational3(Math.abs(lat))) { buf.writeUInt32LE(n, dataAt); buf.writeUInt32LE(d, dataAt + 4); dataAt += 8; } g += 12;
  buf.writeUInt16LE(3, g); buf.writeUInt16LE(2, g + 2); buf.writeUInt32LE(2, g + 4); buf.write(lon >= 0 ? 'E ' : 'W ', g + 8); g += 12;
  entry(g, 4, 5, 3, dataAt); for (const [n, d] of rational3(Math.abs(lon))) { buf.writeUInt32LE(n, dataAt); buf.writeUInt32LE(d, dataAt + 4); dataAt += 8; } g += 12;
  buf.writeUInt32LE(0, g);
  void enc; void chunks;
  return buf.subarray(0, dataAt);
}
function insertExif(jpeg, payload) {
  const len = payload.length + 8;
  const seg = Buffer.concat([Buffer.from([0xff, 0xe1, (len >> 8) & 0xff, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]), payload]);
  // after APP0 if present
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + ((jpeg[4] << 8) | jpeg[5]);
  return Buffer.concat([jpeg.subarray(0, at), seg, jpeg.subarray(at)]);
}
try {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 640, 480);
    grad.addColorStop(0, '#4f46e5'); grad.addColorStop(1, '#0ea5e9');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 72px sans-serif'; ctx.fillText('PixelFit', 120, 260);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `hsl(${i * 9} 80% 60%)`; ctx.beginPath(); ctx.arc(40 + i * 15, 420, 10, 0, 7); ctx.fill(); }
    return c.toDataURL('image/jpeg', 0.9);
  });
  await browser.close();
  const photo = Buffer.from(dataUrl.split(',')[1], 'base64');
  writeFileSync(join(OUT, 'photo.jpg'), photo);
  writeFileSync(join(OUT, 'exif.jpg'), insertExif(photo, exifPayload()));
  console.log('photo.jpg + exif.jpg written');
} catch (err) {
  console.warn('Skipped photo.jpg/exif.jpg (Playwright Chromium not available):', err.message);
}

/* ---------- PDF with embedded JPEG photos (for compress / extract tests) ---------- */
try {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const photo = readFileSync(join(OUT, 'photo.jpg'));
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const jpg = await doc.embedJpg(photo);
  for (let i = 1; i <= 3; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Photo page ${i}`, { x: 72, y: 740, size: 20, font });
    page.drawImage(jpg, { x: 72, y: 300, width: 468, height: 351 });
  }
  doc.setTitle('Fixture with images');
  doc.setAuthor('PixelFit');
  writeFileSync(join(OUT, 'images.pdf'), await doc.save({ useObjectStreams: false }));
  console.log('images.pdf written');
} catch (err) {
  console.warn('Skipped images.pdf:', err.message);
}

console.log('fixtures written to', OUT);
