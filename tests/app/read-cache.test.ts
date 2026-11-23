import { cachedRead, invalidateReadCache } from '@/lib/read-cache';
beforeEach(() => invalidateReadCache());
afterEach(() => jest.useRealTimers());

test('coalesces concurrent requests and expires after completion', async () => {
  jest.useFakeTimers().setSystemTime(1000);
  const read = jest.fn(async () => 42);
  expect(await Promise.all([cachedRead('a', read), cachedRead('a', read)])).toEqual([42, 42]);
  expect(read).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(30001);
  await cachedRead('a', read);
  expect(read).toHaveBeenCalledTimes(2);
});

test('failed reads do not block retry', async () => {
  const read = jest.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(42);
  await expect(cachedRead('a', read)).rejects.toThrow('offline');
  expect(await cachedRead('a', read)).toBe(42);
});

test('invalidation prevents an old in-flight request from repopulating the cache', async () => {
  let finish!: (value: number) => void;
  const old = cachedRead(
    'a',
    () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
  );
  await Promise.resolve();
  invalidateReadCache();
  expect(await cachedRead('a', async () => 2)).toBe(2);
  finish(1);
  await old;
  expect(await cachedRead('a', async () => 3)).toBe(2);
});

test('distinct account and profile keys do not share results', async () => {
  expect(await cachedRead('account-a:profile', async () => 'A')).toBe('A');
  expect(await cachedRead('account-b:profile', async () => 'B')).toBe('B');
});
