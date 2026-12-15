#!/usr/bin/env node
/**
 * Draws the Coopbook launcher icons without any image dependencies, in the
 * five Android densities. The mark is a white C on the app's green, matching
 * the SVG tab icon the site and single-file download use.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const root = process.cwd();
const GREEN = [31, 93, 58, 255];
const WHITE = [255, 255, 255, 255];

const GLYPHS = {
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
};

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x, y, size, radius) {
  if (radius <= 0) return true;
  const cx = x < radius ? radius : x > size - radius ? size - radius : null;
  const cy = y < radius ? radius : y > size - radius ? size - radius : null;
  if (cx === null || cy === null) return true;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

function paintIcon(size, { rounded = true, scale = 10 } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = rounded ? size * 0.22 : 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!insideRoundedRect(x + 0.5, y + 0.5, size, radius)) continue;
      rgba.set(GREEN, (y * size + x) * 4);
    }
  }

  const cell = Math.max(2, Math.floor(size / scale));
  const glyph = GLYPHS.C;
  const totalWidth = glyph[0].length * cell;
  const totalHeight = glyph.length * cell;
  const originX = Math.floor((size - totalWidth) / 2);
  const originY = Math.floor((size - totalHeight) / 2);

  glyph.forEach((row, rowIndex) => {
    for (let column = 0; column < row.length; column += 1) {
      if (row[column] !== '1') continue;
      const left = originX + column * cell;
      const top = originY + rowIndex * cell;
      for (let y = top; y < top + cell; y += 1) {
        for (let x = left; x < left + cell; x += 1) {
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          rgba.set(WHITE, (y * size + x) * 4);
        }
      }
    }
  });

  return encodePng(size, rgba);
}

const outputs = [
  ['android-apk-coopbook/res/mipmap-mdpi/ic_launcher.png', 48],
  ['android-apk-coopbook/res/mipmap-hdpi/ic_launcher.png', 72],
  ['android-apk-coopbook/res/mipmap-xhdpi/ic_launcher.png', 96],
  ['android-apk-coopbook/res/mipmap-xxhdpi/ic_launcher.png', 144],
  ['android-apk-coopbook/res/mipmap-xxxhdpi/ic_launcher.png', 192],
];

for (const [relative, size] of outputs) {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, paintIcon(size));
  console.log(`Icon ${relative} (${size}x${size})`);
}
