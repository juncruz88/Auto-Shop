/*
 * Both live-site checks fetch a deployed site once a day, so a single dropped
 * connection or one 502 from the edge must not fail the run. scripts/live-fetch.mjs
 * holds that retry; these tests cover what it retries, what it does not, and
 * that it gives up.
 */
import { describe, expect, it } from 'vitest';
import { cacheBusted, fetchLive, fetchOnce, transientStatus } from '../scripts/live-fetch.mjs';

function response(status, body = `status ${status}`) {
  return new Response(body, { status });
}

/** A fetch that answers each call from `answers`, recording what it was asked. */
function stubFetch(...answers) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error('the test stub ran out of answers');
    return next;
  };
  return { calls, fetchImpl };
}

const fast = { delayMs: 0 };

describe('live fetch retry', () => {
  it('treats a 5xx, a timeout and a rate limit as transient', () => {
    expect([500, 502, 503, 504, 408, 429].every(transientStatus)).toBe(true);
  });

  it('does not retry a settled answer', () => {
    expect([200, 204, 301, 403, 404, 410].some(transientStatus)).toBe(false);
  });

  it('returns the first good response without asking again', async () => {
    const { calls, fetchImpl } = stubFetch(response(200, 'ok'));
    const result = await fetchLive('https://example.test/sw.js', { ...fast, fetchImpl });
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('retries a 502 and returns the answer behind it', async () => {
    const { calls, fetchImpl } = stubFetch(response(502), response(200, 'ok'));
    const result = await fetchLive('https://example.test/sw.js', { ...fast, fetchImpl });
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it('retries a dropped connection and returns the answer behind it', async () => {
    const { calls, fetchImpl } = stubFetch(new Error('fetch failed'), response(200, 'ok'));
    const result = await fetchLive('https://example.test/sw.js', { ...fast, fetchImpl });
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it('returns the last response when every attempt is a 5xx', async () => {
    const { calls, fetchImpl } = stubFetch(response(500), response(503), response(504));
    const result = await fetchLive('https://example.test/sw.js', { ...fast, fetchImpl });
    expect(result.status).toBe(504);
    expect(calls).toHaveLength(3);
  });

  it('throws the last network error when every attempt fails', async () => {
    const { calls, fetchImpl } = stubFetch(
      new Error('first'),
      new Error('second'),
      new Error('third'),
    );
    await expect(fetchLive('https://example.test/sw.js', { ...fast, fetchImpl })).rejects.toThrow(
      'third',
    );
    expect(calls).toHaveLength(3);
  });

  it('does not retry a 404 unless the caller asks for it', async () => {
    const plain = stubFetch(response(404));
    await fetchLive('https://example.test/app.js', { ...fast, fetchImpl: plain.fetchImpl });
    expect(plain.calls).toHaveLength(1);

    const asked = stubFetch(response(404), response(200, 'ok'));
    const result = await fetchLive('https://example.test/app.js', {
      ...fast,
      retry: (status) => status === 404,
      fetchImpl: asked.fetchImpl,
    });
    expect(result.status).toBe(200);
    expect(asked.calls).toHaveLength(2);
  });

  it('asks for a fresh URL every attempt and never a cached copy', async () => {
    const { calls, fetchImpl } = stubFetch(response(503), response(200, 'ok'));
    await fetchLive('https://example.test/sw.js', { ...fast, fetchImpl });
    expect(calls.map((call) => call.url)).toEqual([
      expect.stringMatching(/^https:\/\/example\.test\/sw\.js\?t=\d+$/),
      expect.stringMatching(/^https:\/\/example\.test\/sw\.js\?t=\d+$/),
    ]);
    expect(calls.every((call) => call.init.cache === 'no-store')).toBe(true);
  });

  it('fetches once, uncached and unretried, for a caller with its own loop', async () => {
    const { calls, fetchImpl } = stubFetch(response(503), response(200, 'ok'));
    const result = await fetchOnce('https://example.test/sw.js', { fetchImpl });
    expect(result.status).toBe(503);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\?t=\d+$/);
    expect(calls[0].init.cache).toBe('no-store');
  });

  it('adds the cache buster after an existing query', () => {
    expect(cacheBusted('https://example.test/a?b=1')).toMatch(/\?b=1&t=\d+$/);
    expect(cacheBusted('https://example.test/a')).toMatch(/\?t=\d+$/);
  });

  it('refuses an attempt count that could not run', async () => {
    await expect(fetchLive('https://example.test/', { attempts: 0 })).rejects.toThrow(
      /positive integer/,
    );
  });
});
