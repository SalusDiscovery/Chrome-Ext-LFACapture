#!/usr/bin/env node
/**
 * Generates clean 16x16, 48x48, and 128x128 PNG extension icons depicting
 * an LFA test strip (white membrane + bright magenta Control & Test lines)
 * on a deep slate rounded tile — zero external npm dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const rCorner = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // Rounded square mask
      const dx = Math.max(0, Math.abs(x + 0.5 - size / 2) - (size / 2 - rCorner));
      const dy = Math.max(0, Math.abs(y + 0.5 - size / 2) - (size / 2 - rCorner));
      const dist = Math.hypot(dx, dy);
      if (dist > rCorner) {
        rgba[idx + 3] = 0;
        continue;
      }

      // Base dark navy-sky gradient
      let r = 15, g = 23 + Math.round(ny * 22), b = 48 + Math.round(ny * 36), a = 255;

      // Cyan outer ring border
      if (dist > rCorner - Math.max(1.2, size * 0.05) || nx < 0.05 || nx > 0.95 || ny < 0.05 || ny > 0.95) {
        r = 14; g = 165; b = 233;
      }

      // Horizontal white LFA strip in the center
      const inStrip = nx >= 0.12 && nx <= 0.88 && ny >= 0.30 && ny <= 0.70;
      if (inStrip) {
        r = 248; g = 250; b = 252;
        // Test line (left, bright pink/magenta)
        if (nx >= 0.31 && nx <= 0.39) {
          r = 219; g = 39; b = 119;
        }
        // Control line (right, deep crimson/magenta)
        if (nx >= 0.63 && nx <= 0.71) {
          r = 190; g = 24; b = 93;
        }
        // Subtle green scan line at top/bottom edge of strip
        if (ny < 0.34 || ny > 0.66) {
          r = 16; g = 185; b = 129;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    }
  }
  return encodePng(size, rgba);
}

for (const sz of [16, 48, 128]) {
  const out = path.join(OUT_DIR, `icon${sz}.png`);
  fs.writeFileSync(out, renderIcon(sz));
  console.log(`Generated ${out}`);
}
