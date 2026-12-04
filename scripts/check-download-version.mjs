#!/usr/bin/env node
/**
 * Guards the tracked downloads/ridgeline-auto-shop.apk against version drift:
 * fails unless its Android versionName and versionCode match the newest
 * vMAJOR.MINOR.PATCH tag, so a hand-set version cannot diverge from tags.
 *
 *   node scripts/check-download-version.mjs                   newest v* tag, exact match
 *   node scripts/check-download-version.mjs --allow-older     pull request mode: an
 *                                                            older APK passes
 *   node scripts/check-download-version.mjs v1.0.17           a specific tag
 *
 * Tags must be available: `git fetch --tags`, and in CI `fetch-depth: 0`.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { latestReleaseTag } from './release-tags.mjs';
import { versionFromTag } from './release-version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apkPath = path.join(root, 'downloads', 'ridgeline-auto-shop.apk');

const STRING_POOL_TYPE = 0x0001;
const START_ELEMENT_TYPE = 0x0102;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
}

function zipEntry(buffer, wanted) {
  let eocd = -1;
  const stop = Math.max(0, buffer.length - 0xffff - 22);
  for (let at = buffer.length - 22; at >= stop; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file: no end of central directory');
  const count = buffer.readUInt16LE(eocd + 10);
  let at = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) {
      throw new Error('not a zip file: bad central directory entry');
    }
    const method = buffer.readUInt16LE(at + 10);
    const compressedSize = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const localOffset = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    if (name === wanted) {
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = buffer.subarray(start, start + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`unsupported zip compression method ${method}`);
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`${wanted} is missing from the APK`);
}

// Lengths in the binary XML string pool: a 1-byte value below 0x80, else two.
function sizedLength(buffer, at) {
  if (buffer[at] & 0x80) {
    return { length: ((buffer[at] & 0x7f) << 8) | buffer[at + 1], bytes: 2 };
  }
  return { length: buffer[at], bytes: 1 };
}

function readStringPool(manifest, start) {
  const headerSize = manifest.readUInt16LE(start + 2);
  const count = manifest.readUInt32LE(start + 8);
  const flags = manifest.readUInt32LE(start + 16);
  const stringsStart = manifest.readUInt32LE(start + 20);
  const offsets = start + headerSize;
  const strings = [];
  for (let index = 0; index < count; index += 1) {
    let at = start + stringsStart + manifest.readUInt32LE(offsets + index * 4);
    if (flags & 0x100) {
      const utf16 = sizedLength(manifest, at);
      at += utf16.bytes;
      const utf8 = sizedLength(manifest, at);
      at += utf8.bytes;
      strings.push(manifest.toString('utf8', at, at + utf8.length));
    } else {
      const length = manifest.readUInt16LE(at);
      at += 2;
      strings.push(manifest.toString('utf16le', at, at + length * 2));
    }
  }
  return strings;
}

function readManifestVersion(manifest) {
  let strings = [];
  for (let at = 8; at + 8 <= manifest.length; ) {
    const type = manifest.readUInt16LE(at);
    const headerSize = manifest.readUInt16LE(at + 2);
    const size = manifest.readUInt32LE(at + 4);
    if (size < 8) break;
    if (type === STRING_POOL_TYPE) {
      strings = readStringPool(manifest, at);
    } else if (type === START_ELEMENT_TYPE) {
      if (strings[manifest.readUInt32LE(at + 20)] === 'manifest') {
        const count = manifest.readUInt16LE(at + 28);
        const attributeStart = manifest.readUInt16LE(at + 24);
        const attributeSize = manifest.readUInt16LE(at + 26) || 20;
        let versionName;
        let versionCode;
        for (let index = 0; index < count; index += 1) {
          const attribute = at + headerSize + attributeStart + index * attributeSize;
          const name = strings[manifest.readUInt32LE(attribute + 4)];
          const dataType = manifest[attribute + 15];
          const data = manifest.readUInt32LE(attribute + 16);
          if (name === 'versionName' && dataType === TYPE_STRING) {
            versionName = strings[data];
          } else if (name === 'versionCode' && dataType === TYPE_INT_DEC) {
            versionCode = data;
          }
        }
        if (versionName !== undefined && versionCode !== undefined) {
          return { versionName, versionCode };
        }
      }
    }
    at += size;
  }
  throw new Error('AndroidManifest.xml has no versionName/versionCode');
}

function versionParts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

function isOlder(actual, expected) {
  const a = versionParts(actual);
  const e = versionParts(expected);
  if (!a || !e) return false;
  return (
    a[0] < e[0] || (a[0] === e[0] && (a[1] < e[1] || (a[1] === e[1] && a[2] < e[2])))
  );
}

export function versionStatus(actual, expected, allowOlder) {
  if (actual.versionName === expected.name && actual.versionCode === expected.code) {
    return 'match';
  }
  if (allowOlder && isOlder(actual.versionName, expected.name)) {
    return 'older';
  }
  return 'mismatch';
}

async function main() {
  try {
    const args = process.argv.slice(2);
    const allowOlder = args.includes('--allow-older');
    const tag = args.find((arg) => !arg.startsWith('--')) ?? latestReleaseTag(root);
    const expected = versionFromTag(tag);
    const apk = await readFile(apkPath).catch(() => null);
    if (!apk) {
      fail(
        `Missing downloads/ridgeline-auto-shop.apk. Commit the APK built from ${tag} (${expected.name}/${expected.code}).`,
      );
    } else {
      const actual = readManifestVersion(zipEntry(apk, 'AndroidManifest.xml'));
      const status = versionStatus(actual, expected, allowOlder);
      if (status === 'match') {
        console.log(
          `OK downloads/ridgeline-auto-shop.apk is ${actual.versionName} (${actual.versionCode}), matching ${tag}.`,
        );
      } else if (status === 'older') {
        console.log(
          `OK downloads/ridgeline-auto-shop.apk is ${actual.versionName} (${actual.versionCode}), older than ${tag}. Pull requests may carry an older APK; a hand-set version newer than the newest tag fails.`,
        );
      } else {
        fail(
          `${tag} is ${expected.name} (${expected.code}), but downloads/ridgeline-auto-shop.apk is ${actual.versionName} (${actual.versionCode}). Build the APK from the tag and commit it instead of setting the version by hand.`,
        );
      }
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
