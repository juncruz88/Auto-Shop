#!/usr/bin/env node
/**
 * Fails when any package in package-lock.json declares an engines.node range
 * that does not accept the Node version in .nvmrc. The lock file and .nvmrc are
 * separate files, so a new dependency that requires a newer Node, or an .nvmrc
 * bump that no longer fits a dependency, would otherwise only show up as a
 * warning or a broken install later.
 *
 *   node scripts/check-lock-engines.mjs
 *
 * Uses a small range evaluator instead of the semver package, so it runs
 * without npm ci and covers the range forms npm writes into engines.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
}

// Returns [major, minor, patch]; a missing or wildcard part is null.
function parseParts(text) {
  if (typeof text !== 'string') return null;
  const clean = text.trim().replace(/^v/, '').replace(/[-+].*$/, '');
  if (clean === '') return null;
  const raw = clean.split('.');
  if (raw.length > 3) return null;
  const parts = raw.map((part) => {
    if (part === '*' || part === 'x' || part === 'X') return null;
    if (!/^\d+$/.test(part)) throw new Error(`Cannot read version: ${text}`);
    return Number(part);
  });
  if (parts[0] === null) return null;
  return [parts[0], parts[1] ?? null, parts[2] ?? null];
}

function fill(parts) {
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

// Next version after a partial: 22 -> 23.0.0, 22.13 -> 22.14.0, 22.13.1 -> 22.13.2.
function bump(parts) {
  if (parts[1] === null) return [parts[0] + 1, 0, 0];
  if (parts[2] === null) return [parts[0], parts[1] + 1, 0];
  return [parts[0], parts[1], parts[2] + 1];
}

function compare(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function passes(op, bound, target) {
  const order = compare(target, bound);
  if (op === '<') return order < 0;
  if (op === '<=') return order <= 0;
  if (op === '>') return order > 0;
  if (op === '>=') return order >= 0;
  return order === 0;
}

// Turns one range token such as "^22.12.0", ">= 24.0.0" or "8.*" into a list
// of { op, v } comparators that must all pass.
function tokenComparators(token) {
  if (token === '' || token === '*' || token === 'x' || token === 'X') return [];
  const match = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(token);
  const op = match[1] ?? '';
  const parts = parseParts(match[2]);
  if (!parts) return [];
  const [major, minor, patch] = parts;
  const low = fill(parts);

  if (op === '^') {
    let upper;
    if (major > 0) upper = [major + 1, 0, 0];
    else if (minor !== null && minor > 0) upper = [0, minor + 1, 0];
    else if (minor !== null && patch !== null) upper = [0, 0, patch + 1];
    else upper = [1, 0, 0];
    return [{ op: '>=', v: low }, { op: '<', v: upper }];
  }
  if (op === '~') return [{ op: '>=', v: low }, { op: '<', v: bump(parts) }];
  if (op === '>') return patch === null ? [{ op: '>=', v: bump(parts) }] : [{ op: '>', v: low }];
  if (op === '<=') return patch === null ? [{ op: '<', v: bump(parts) }] : [{ op: '<=', v: low }];
  if (op === '>=' || op === '<') return [{ op, v: low }];
  if (op === '=' || patch === null) {
    return patch === null ? [{ op: '>=', v: low }, { op: '<', v: bump(parts) }] : [{ op: '=', v: low }];
  }
  return [{ op: '=', v: low }];
}

export function accepts(range, target) {
  const normalized = range.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
  return normalized.split('||').some((branch) => {
    const text = branch.trim().replace(/(\S+)\s+-\s+(\S+)/g, '>=$1 <=$2');
    if (text === '') return true;
    return text
      .split(/\s+/)
      .flatMap(tokenComparators)
      .every(({ op, v }) => passes(op, v, target));
  });
}

async function main() {
  try {
    const nvmrc = (await readFile(path.join(root, '.nvmrc'), 'utf8'))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (!nvmrc) throw new Error('.nvmrc does not name a Node version.');
    const target = fill(parseParts(nvmrc));
    const targetLabel = target.join('.');

    const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
    const failures = [];
    let checked = 0;
    for (const [entryPath, pkg] of Object.entries(lock.packages ?? {})) {
      const range = pkg?.engines?.node;
      if (typeof range !== 'string') continue;
      checked++;
      let ok = false;
      try {
        ok = accepts(range, target);
      } catch (error) {
        failures.push({ name: entryPath || '(root)', range, reason: error.message });
        continue;
      }
      if (!ok) failures.push({ name: entryPath || '(root)', range });
    }

    if (failures.length > 0) {
      for (const { name, range, reason } of failures) {
        fail(
          `${name} declares engines.node "${range}", which does not accept Node ${targetLabel} from .nvmrc.${reason ? ` (${reason})` : ''}`,
        );
      }
    } else {
      console.log(`OK all ${checked} engines.node ranges in package-lock.json accept Node ${targetLabel} from .nvmrc.`);
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
