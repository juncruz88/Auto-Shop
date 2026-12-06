#!/usr/bin/env node
/**
 * Checks that a Coopbook release tag names what the tagged tree ships: the
 * version in both tracked Coopbook APKs and in the newest entry of
 * apps/coopbook/RELEASE-NOTES.md must be the tag's version, and the annotation
 * must say that version too.
 *
 *   node scripts/check-coopbook-tag.mjs v1.0.4
 *
 * The pull-request guards compare the notes with the APK, never either with the
 * tag, because version tags are shared by both apps and only the annotation
 * says which app a tag releases. A Coopbook tag cut from a commit that still
 * ships the previous APK would otherwise pass every other check and hand out a
 * release that is not the version it is named after.
 *
 * A tag whose annotation names Ridgeline is not a Coopbook release and passes.
 * Tags must be available: `git fetch --tags`, and in CI `fetch-depth: 0`.
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readApkVersion } from './apk-manifest.mjs';
import { APK_FILES, NOTES_FILE, latestRelease } from './check-coopbook-apk-version.mjs';
import { versionFromTag } from './release-version.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

export function annotationOf(tag) {
  return git(['for-each-ref', '--format=%(contents:subject)', `refs/tags/${tag}`]);
}

/**
 * Every way the tag and the tagged tree disagree. `apks` holds one entry per
 * tracked APK: `{ file, version }`, where version is null when the APK cannot
 * be read. A tag that does not name Coopbook has nothing to check here.
 */
export function coopbookTagProblems({ tag, subject, notes, apks }) {
  const annotation = (subject ?? '').trim();
  if (!annotation.startsWith('Coopbook')) return [];

  const expected = versionFromTag(tag);
  const problems = [];

  const wanted = `Coopbook ${expected.name}`;
  if (annotation !== wanted) {
    problems.push(
      `the annotation reads "${annotation}", but ${tag} is version ${expected.name}. ` +
        `Recreate it with git tag -a ${tag} <sha> -m "${wanted}".`,
    );
  }

  try {
    const release = latestRelease(notes);
    if (release.name !== expected.name || release.code !== expected.code) {
      problems.push(
        `${NOTES_FILE} announces ${release.name} (${release.code}), but ${tag} is ` +
          `${expected.name} (${expected.code}). Cut the tag from the commit that ships that release, ` +
          `or add its notes entry and rebuild the APK.`,
      );
    }
  } catch (error) {
    problems.push(`${NOTES_FILE} ${error.message}`);
  }

  if (apks.length === 0) {
    problems.push(`no Coopbook APK is tracked, so ${tag} has no APK to release.`);
  }

  for (const { file, version } of apks) {
    if (version === null) {
      problems.push(`${file} cannot be read as an APK, so it cannot carry ${expected.name} (${expected.code}).`);
      continue;
    }
    if (version.versionName !== expected.name || version.versionCode !== expected.code) {
      problems.push(
        `${file} is ${version.versionName} (${version.versionCode}), but ${tag} is ` +
          `${expected.name} (${expected.code}).`,
      );
    }
  }

  return problems;
}

async function main() {
  const tag = (process.argv[2] ?? '').trim();
  if (!tag) {
    console.error('::error::Pass the tag to check, for example: node scripts/check-coopbook-tag.mjs v1.0.4');
    process.exitCode = 1;
    return;
  }

  let subject;
  try {
    subject = annotationOf(tag);
  } catch (error) {
    console.error(`::error::Cannot read the annotation of ${tag}: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (!subject) {
    console.error(
      `::error::${tag} has no annotation, so it cannot say which app it releases. ` +
        `Recreate it with git tag -a ${tag} <sha> -m "Coopbook ${tag.slice(1)}" (or with a Ridgeline message).`,
    );
    process.exitCode = 1;
    return;
  }

  if (!subject.startsWith('Coopbook')) {
    console.log(`OK ${tag} is not a Coopbook tag, so there is no Coopbook release to check.`);
    return;
  }

  const notes = await readFile(path.join(root, NOTES_FILE), 'utf8').catch(() => null);
  if (notes === null) {
    console.error(`::error::Missing ${NOTES_FILE}. The release notes are what ${tag} is checked against.`);
    process.exitCode = 1;
    return;
  }

  const apks = [];
  for (const file of APK_FILES) {
    const apk = await readFile(path.join(root, file)).catch(() => null);
    if (apk === null) continue;
    let version = null;
    try {
      version = readApkVersion(apk);
    } catch {
      version = null;
    }
    apks.push({ file, version });
  }

  let problems;
  try {
    problems = coopbookTagProblems({ tag, subject, notes, apks });
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`::error::${problem}`);
    process.exitCode = 1;
    return;
  }

  const { name, code } = versionFromTag(tag);
  console.log(
    `OK ${tag} ships Coopbook ${name} (${code}) in the newest release notes and ${apks.length} tracked APK${
      apks.length === 1 ? '' : 's'
    }.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
