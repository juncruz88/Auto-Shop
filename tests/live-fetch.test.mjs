/*
 * Both live-site checks fetch a deployed site once a day, so a single dropped
 * connection or one 502 from the edge must not fail the run. scripts/live-fetch.mjs
 * holds that retry, and a deadline on every attempt so a stalled connection
 * cannot hang the scheduled run; these tests cover what it retries, what it
 * does not, when it gives up, and that an attempt cannot outlive its timeout.
 */
import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_TIMEOUT_MS,
  cacheBusted,
  fetchLive,
  fetchOnce,
  transientStatus,
} from '../scripts/live-fetch.mjs';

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

describe('live fetch deadline', () => {
  /** A fetch that never answers until the attempt's own signal aborts it. */
  function stalledFetch() {
    const calls = [];
    const fetchImpl = (url, init) => {
      calls.push(url);
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    };
    return { calls, fetchImpl };
  }

  it('is a short deadline, not an open connection', () => {
    expect(ATTEMPT_TIMEOUT_MS).toBeGreaterThan(0);
    expect(ATTEMPT_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
  });

  it('gives the attempt an abort signal to cut it off', async () => {
    const { calls, fetchImpl } = stubFetch(response(200, 'ok'));
    await fetchOnce('https://example.test/sw.js', { fetchImpl, timeoutMs: 50 });
    expect(calls).toHaveLength(1);
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it('abandons a stalled attempt, names it, and retries it', async () => {
    const calls = [];
    const fetchImpl = (url, init) => {
      calls.push(url);
      if (calls.length > 1) return Promise.resolve(response(200, 'ok'));
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    };
    const result = await fetchLive('https://example.test/sw.js', {
      attempts: 2,
      delayMs: 0,
      timeoutMs: 20,
      fetchImpl,
    });
    expect(result.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it('reports a deadline rather than a bare abort', async () => {
    const { fetchImpl } = stalledFetch();
    await expect(
      fetchOnce('https://example.test/sw.js', { fetchImpl, timeoutMs: 20 }),
    ).rejects.toThrow(/no response within 20ms/);
  });

  it('gives up after the last stalled attempt', async () => {
    const { calls, fetchImpl } = stalledFetch();
    await expect(
      fetchLive('https://example.test/sw.js', { attempts: 2, delayMs: 0, timeoutMs: 20, fetchImpl }),
    ).rejects.toThrow(/no response within 20ms/);
    expect(calls).toHaveLength(2);
  });

  it('refuses a deadline that could not work', async () => {
    await expect(fetchOnce('https://example.test/', { timeoutMs: 0 })).rejects.toThrow(
      /positive number/,
    );
  });
});
