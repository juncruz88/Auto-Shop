#!/usr/bin/env node
/**
 * The one retry the live-site checks share. A scheduled run against a live site
 * fails on a single dropped connection or one 502 from the edge, which says
 * nothing about the deploy, so check:coopbook-deploy and check:coopbook-offline
 * fetch through here: a network error, a 5xx, a 408 or a 429 is retried a
 * couple of times. A 404 is not retried unless the caller asks for it, because
 * for a settled deploy a missing file is a real failure rather than a blip.
 *
 * The retry is short on purpose: three attempts a second apart cost about two
 * seconds, so a run that is genuinely broken still reports within seconds.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Statuses that mean "try again", besides every 5xx. */
export const RETRYABLE_STATUSES = [408, 429];

/** Whether a status is worth retrying: any 5xx, plus a timeout or rate limit. */
export function transientStatus(status) {
  return status >= 500 || RETRYABLE_STATUSES.includes(status);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A URL no cache in front of the site can answer from its copy. */
export function cacheBusted(url) {
  return `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
}

/**
 * Fetch a live URL, retrying a transient failure up to `attempts` times. The
 * last response is returned whatever its status, so the caller names the HTTP
 * error the way it names any other; a network error on the last attempt throws.
 */
export async function fetchLive(
  url,
  { attempts = 3, delayMs = 1000, retry = transientStatus, fetchImpl = fetch } = {},
) {
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error(`attempts must be a positive integer, got ${attempts}`);
  }

  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(cacheBusted(url), { cache: 'no-store' });
      if (!retry(response.status) || attempt === attempts) return response;
      lastError = new Error(`${url}: HTTP ${response.status}`);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === attempts) throw lastError;
    }
    if (delayMs > 0) await sleep(delayMs);
  }

  throw lastError ?? new Error(`${url}: no attempt was made`);
}

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error('usage: node scripts/live-fetch.mjs <url>');
    process.exitCode = 2;
    return;
  }
  const response = await fetchLive(url);
  console.log(`${url}: HTTP ${response.status}`);
  if (!response.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
