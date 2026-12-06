#!/usr/bin/env node
/**
 * What the live-site checks share about a flaky network: one cache-busted fetch
 * with a deadline, the rule for which failures are worth another try, and a
 * short retry built on both. check:coopbook-deploy uses the retry;
 * check:coopbook-offline drives its own loop over `fetchOnce` because it also
 * has to wait for a deploy to land. Either way there is one policy per check,
 * never a retry inside a retry.
 *
 * Every attempt is abandoned after `ATTEMPT_TIMEOUT_MS`: a connection that
 * stalls never answers, and a scheduled job has no deadline of its own, so
 * without one the daily run would hang instead of failing. The retry is short
 * on purpose: three attempts a second apart cost about two seconds, so a run
 * that is genuinely broken still reports within seconds.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Statuses that mean "try again", besides every 5xx. */
export const RETRYABLE_STATUSES = [408, 429];

/**
 * How long one attempt may take before it is abandoned. The live files are
 * small, so ten seconds is already far past a healthy response.
 */
export const ATTEMPT_TIMEOUT_MS = 10_000;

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
 * One cache-busted, uncached fetch with a deadline. No retry: the caller owns
 * that decision. A stalled attempt is named for what it was rather than left as
 * a bare abort, so the report says the site did not answer in time.
 */
export async function fetchOnce(
  url,
  { fetchImpl = fetch, timeoutMs = ATTEMPT_TIMEOUT_MS } = {},
) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`timeoutMs must be a positive number of milliseconds, got ${timeoutMs}`);
  }
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await fetchImpl(cacheBusted(url), { cache: 'no-store', signal });
  } catch (error) {
    // The only thing that aborts here is our own deadline, so this is a stall.
    if (signal.aborted) throw new Error(`${url}: no response within ${timeoutMs}ms`);
    throw error;
  }
}

/**
 * Fetch a live URL, retrying a transient failure up to `attempts` times. The
 * last response is returned whatever its status, so the caller names the HTTP
 * error the way it names any other; a network error or a timed-out attempt on
 * the last try throws.
 */
export async function fetchLive(
  url,
  {
    attempts = 3,
    delayMs = 1000,
    retry = transientStatus,
    fetchImpl = fetch,
    timeoutMs = ATTEMPT_TIMEOUT_MS,
  } = {},
) {
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error(`attempts must be a positive integer, got ${attempts}`);
  }

  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchOnce(url, { fetchImpl, timeoutMs });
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
