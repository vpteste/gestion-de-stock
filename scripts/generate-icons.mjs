// Génère les icônes PNG de StockFacile sans dépendance externe.
// Usage : npm run icons
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');

const BRAND = [11, 93, 75]; // #0B5D4B
const CREAM = [246, 244, 239]; // #F6F4EF
const ACCENT = [194, 65, 12]; // #C2410C

function crc32(buf) {
  let c;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectContains(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Rend une icône carrée. maskable=true : fond plein bord à bord, motif dans la zone sûre. */
function renderIcon(size, { maskable = false, rounded = true } = {}) {
  const out = Buffer.alloc(size * size * 4);
  const SS = 4; // suréchantillonnage pour l'anticrénelage
  const s = maskable ? 0.78 : 1; // réduction du motif pour la zone sûre maskable
  const off = (1 - s) / 2;

  const inGlyph = (u, v) => {
    // u, v dans [0,1] de la zone du motif
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    // Boîte : couvercle + corps
    const lid = u >= 0.1 && u <= 0.9 && v >= 0.28 && v <= 0.4;
    const body = u >= 0.15 && u <= 0.85 && v >= 0.4 && v <= 0.78;
    if (!lid && !body) return null;
    // Ruban adhésif vertical
    const tape = u >= 0.43 && u <= 0.57 && v >= 0.28 && v <= 0.78;
    if (tape) return ACCENT;
    return CREAM;
  };

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (!maskable && rounded && !roundedRectContains(x, y, 0.04, 0.04, 0.96, 0.96, 0.2)) continue;
          let col = BRAND;
          const u = (x - off) / s;
          const v = (y - off) / s;
          const gcol = inGlyph(u, v);
          if (gcol) col = gcol;
          r += col[0];
          g += col[1];
          b += col[2];
          a += 255;
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const alpha = a / n;
      // Couleur moyennee sur les echantillons couverts uniquement (evite les halos sombres).
      const covered = a / 255;
      out[i] = covered ? Math.round(r / covered) : 0;
      out[i + 1] = covered ? Math.round(g / covered) : 0;
      out[i + 2] = covered ? Math.round(b / covered) : 0;
      out[i + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, size, out);
}

mkdirSync(outDir, { recursive: true });
const targets = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }],
];
for (const [name, size, opts] of targets) {
  const png = renderIcon(size, opts);
  writeFileSync(join(outDir, name), png);
  console.log(`✓ public/icons/${name} (${size}×${size}, ${png.length} octets)`);
}
