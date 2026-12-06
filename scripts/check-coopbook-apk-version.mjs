#!/usr/bin/env node
/**
 * Checks the committed Coopbook APK carries the version its release notes
 * announce. build:apk:coopbook takes both values from COOPBOOK_VERSION_NAME and
 * COOPBOOK_VERSION_CODE, and staging copies whatever file it finds, so an APK
 * built before the version bump (or with a hand-set code) can be committed
 * while the notes already describe the new release. A farmer reads those notes
 * before installing, so the two must agree.
 *
 * The notes are newest first, and each entry states its release as
 * "(1.0.4 / 1000004)": the heading names the version, the parenthetical names
 * the version code the APK must carry.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readApkVersion } from './apk-manifest.mjs';

/** Both tracked copies: the build output and the one the site serves. */
export const APK_FILES = ['downloads/coopbook.apk', 'apps/coopbook/downloads/coopbook.apk'];

export const NOTES_FILE = 'apps/coopbook/RELEASE-NOTES.md';

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Every release-notes entry, newest first, with the version code each states.
 * Throws when an entry cannot say its code, so the checks fail loudly instead
 * of comparing against nothing.
 */
export function releaseEntries(notes) {
  const lines = notes.split('\n');
  const headings = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^## \d+\.\d+\.\d+$/.test(lines[index])) {
      headings.push({ name: lines[index].slice(3).trim(), at: index });
    }
  }
  if (headings.length === 0) {
    throw new Error('has no "## MAJOR.MINOR.PATCH" release heading.');
  }

  return headings.map((heading, position) => {
    const next = lines.findIndex((line, index) => index > heading.at && line.startsWith('## '));
    const body = lines.slice(heading.at + 1, next < 0 ? lines.length : next).join('\n');
    const stated = new RegExp(`\\(${escapeRegExp(heading.name)} / (\\d+)\\)`).exec(body);
    if (stated === null) {
      throw new Error(
        position === 0
          ? `'s newest entry (${heading.name}) does not state its version code. ` +
            `Write it as "(${heading.name} / <code>)" next to the release so the APK can be compared with it.`
          : `'s entry (${heading.name}) does not state its version code. ` +
            `Write it as "(${heading.name} / <code>)" so the release history can be checked.`,
      );
    }
    return { name: heading.name, code: Number(stated[1]) };
  });
}

/** The newest release-notes entry's version name and code. */
export function latestRelease(notes) {
  return releaseEntries(notes)[0];
}

/**
 * Every place the notes' version codes do not rise from one release to the
 * next. The notes are newest first, so each entry must carry a lower code than
 * the one above it: a reused or lowered code ships an APK that a phone which
 * installed the newer build refuses to install over it.
 */
export function versionCodeProblems(entries) {
  const problems = [];
  for (let index = 1; index < entries.length; index += 1) {
    const newer = entries[index - 1];
    const older = entries[index];
    if (older.code >= newer.code) {
      problems.push(
        `${NOTES_FILE} gives ${older.name} version code ${older.code}, which is not lower than ` +
          `${newer.name}'s ${newer.code}. Each release must raise the code over the one before it, ` +
          `or a phone that installed ${newer.name} cannot install ${older.name}.`,
      );
    }
  }
  return problems;
}

async function main() {
  const notes = await readFile(path.join(process.cwd(), NOTES_FILE), 'utf8').catch(() => null);
  if (notes === null) {
    console.error(`::error::Missing ${NOTES_FILE}. The release notes are what the APK version is checked against.`);
    process.exitCode = 1;
    return;
  }

  let entries;
  try {
    entries = releaseEntries(notes);
  } catch (error) {
    console.error(`::error::${NOTES_FILE} ${error.message}`);
    process.exitCode = 1;
    return;
  }
  const release = entries[0];

  let checked = 0;
  let failed = false;

  for (const problem of versionCodeProblems(entries)) {
    failed = true;
    console.error(`::error::${problem}`);
  }

  for (const file of APK_FILES) {
    const apk = await readFile(path.join(process.cwd(), file)).catch(() => null);
    if (apk === null) continue;
    checked += 1;

    let actual;
    try {
      actual = readApkVersion(apk);
    } catch (error) {
      failed = true;
      console.error(`::error::${file} cannot be read as an APK: ${error.message}.`);
      continue;
    }

    if (actual.versionName === release.name && actual.versionCode === release.code) {
      console.log(
        `OK ${file} is ${actual.versionName} (${actual.versionCode}), matching the newest release notes entry.`,
      );
      continue;
    }

    failed = true;
    console.error(
      `::error::${file} is ${actual.versionName} (${actual.versionCode}), but ${NOTES_FILE} announces ` +
        `${release.name} (${release.code}). Rebuild it with COOPBOOK_VERSION_NAME=${release.name} ` +
        `COOPBOOK_VERSION_CODE=${release.code}, then run npm run stage:coopbook-downloads and commit both copies.`,
    );
  }

  if (checked === 0) console.log('No Coopbook APK is tracked, so there is nothing to check.');
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
