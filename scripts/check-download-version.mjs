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
import { readApkVersion } from './apk-manifest.mjs';
import { latestReleaseTag } from './release-tags.mjs';
import { versionFromTag } from './release-version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apkPath = path.join(root, 'downloads', 'ridgeline-auto-shop.apk');

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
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
      const actual = readApkVersion(apk);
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
