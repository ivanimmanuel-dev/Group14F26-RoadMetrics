import { ownedRead } from '@/storage/owned-read';
import { supabase } from '@/lib/supabase';
import { invalidateReadCache } from '@/lib/read-cache';
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: jest.fn() } } }));
const session = (owner: string) => ({ data: { session: { user: { id: owner } } }, error: null });
const getSession = supabase.auth.getSession as jest.Mock;
beforeEach(() => {
  invalidateReadCache();
  getSession.mockReset().mockResolvedValue(session('a'));
});

test('account switches discard an in-flight owned result', async () => {
  const read = jest.fn(async () => {
    getSession.mockResolvedValue(session('b'));
    return 'private';
  });
  await expect(ownedRead(['trip'], read)).rejects.toThrow('account changed');
  const fresh = jest.fn(async () => 'other');
  expect(await ownedRead(['trip'], fresh)).toBe('other');
  expect(fresh).toHaveBeenCalledTimes(1);
});

test('a concurrent save invalidates and automatically retries the read once', async () => {
  const read = jest
    .fn()
    .mockImplementationOnce(async () => {
      invalidateReadCache();
      return 'old';
    })
    .mockResolvedValue('new');
  expect(await ownedRead(['trip'], read)).toBe('new');
  expect(read).toHaveBeenCalledTimes(2);
});

test('continuous invalidation is bounded and rejected', async () => {
  const read = jest.fn(async () => {
    invalidateReadCache();
    return 'old';
  });
  await expect(ownedRead(['trip'], read)).rejects.toThrow('changed while loading');
  expect(read).toHaveBeenCalledTimes(2);
});
