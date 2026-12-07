import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithTimeout } from '../../src/lib/network.ts';

test('HTTP timeout aborts the request and allows a subsequent request', async () => {
  const original = globalThis.fetch;
  let signal;
  globalThis.fetch = async (_input, init) => {
    signal = init.signal;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  };
  try {
    await assert.rejects(fetchWithTimeout('https://example.com', undefined, 10), /timed out/);
    assert.equal(signal.aborted, true);
    globalThis.fetch = async () => new Response('ok');
    assert.equal(await (await fetchWithTimeout('https://example.com')).text(), 'ok');
  } finally { globalThis.fetch = original; }
});

test('caller cancellation is forwarded and retains its error', async () => {
  const original = globalThis.fetch;
  const caller = new AbortController();
  globalThis.fetch = async (_input, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('caller cancelled')), { once: true });
  });
  try {
    const request = fetchWithTimeout('https://example.com', { signal: caller.signal });
    caller.abort();
    await assert.rejects(request, /caller cancelled/);
  } finally { globalThis.fetch = original; }
});

test('successful requests release timers and do not abort later', async () => {
  const original = globalThis.fetch;
  let signal;
  globalThis.fetch = async (_input, init) => { signal = init.signal; return new Response('ok'); };
  try {
    await fetchWithTimeout('https://example.com', undefined, 10);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(signal.aborted, false);
  } finally { globalThis.fetch = original; }
});
