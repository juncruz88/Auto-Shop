#!/usr/bin/env node
/**
 * Draws the Manong Tom Taxi app icons without any image dependencies.
 * Outputs the PWA icons plus the five Android launcher densities.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const root = process.cwd();
const GREEN = [38, 115, 77, 255];
const WHITE = [255, 255, 255, 255];

const GLYPHS = {
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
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

function paintIcon(size, { rounded = true, scale = 14 } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = rounded ? size * 0.22 : 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!insideRoundedRect(x + 0.5, y + 0.5, size, radius)) continue;
      const at = (y * size + x) * 4;
      rgba.set(GREEN, at);
    }
  }

  const cell = Math.max(2, Math.floor(size / scale));
  const letters = ['M', 'T'];
  const totalWidth = 11 * cell;
  const totalHeight = 7 * cell;
  const originX = Math.floor((size - totalWidth) / 2);
  const originY = Math.floor((size - totalHeight) / 2);

  letters.forEach((letter, index) => {
    const glyph = GLYPHS[letter];
    const glyphX = originX + index * 6 * cell;
    glyph.forEach((row, rowIndex) => {
      for (let column = 0; column < row.length; column += 1) {
        if (row[column] !== '1') continue;
        const left = glyphX + column * cell;
        const top = originY + rowIndex * cell;
        for (let y = top; y < top + cell; y += 1) {
          for (let x = left; x < left + cell; x += 1) {
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            rgba.set(WHITE, (y * size + x) * 4);
          }
        }
      }
    });
  });

  return encodePng(size, rgba);
}

const outputs = [
  ['apps/manong-tom-taxi/icons/icon-192.png', 192, { scale: 14 }],
  ['apps/manong-tom-taxi/icons/icon-512.png', 512, { scale: 14 }],
  ['apps/manong-tom-taxi/icons/icon-maskable-512.png', 512, { rounded: false, scale: 20 }],
  ['apps/manong-tom-taxi/icons/apple-touch-icon.png', 180, { rounded: false, scale: 15 }],
  ['android-apk-manongtom/res/mipmap-mdpi/ic_launcher.png', 48, { scale: 14 }],
  ['android-apk-manongtom/res/mipmap-hdpi/ic_launcher.png', 72, { scale: 14 }],
  ['android-apk-manongtom/res/mipmap-xhdpi/ic_launcher.png', 96, { scale: 14 }],
  ['android-apk-manongtom/res/mipmap-xxhdpi/ic_launcher.png', 144, { scale: 14 }],
  ['android-apk-manongtom/res/mipmap-xxxhdpi/ic_launcher.png', 192, { scale: 14 }],
];

for (const [relative, size, options] of outputs) {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, paintIcon(size, options));
  console.log(`Icon ${relative} (${size}x${size})`);
}
