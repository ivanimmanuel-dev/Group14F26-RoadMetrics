import { invalidateReadCache } from '@/lib/read-cache';
import { supabase } from '@/lib/supabase';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { analyzeTrip } from '@/lib/driving-analysis';
import { createCsvTestTrip } from '@/fixtures/csv-test-trip';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: jest.fn(),
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: { user: { id: 'owner' } } },
        error: null,
      })),
    },
  },
}));
const rpc = supabase.rpc as jest.Mock;
const analysis = analyzeTrip(createCsvTestTrip({ id: 'trip', driverProfileId: 'profile' }));
beforeEach(() => {
  rpc.mockReset();
  invalidateReadCache();
});
test('replacement sends the full result in a single RPC without mutating it', async () => {
  rpc.mockResolvedValue({ error: null });
  const before = JSON.stringify(analysis);
  await cloudTripAnalysis.replaceAnalysis(analysis);
  expect(rpc.mock.calls).toEqual([['replace_trip_analysis', { payload: analysis }]]);
  expect(JSON.stringify(analysis)).toBe(before);
});
test('retrieval scopes the RPC by both trip and profile and returns stored evidence', async () => {
  rpc.mockResolvedValue({ data: analysis, error: null });
  expect(await cloudTripAnalysis.getAnalysis('profile', 'trip')).toEqual(analysis);
  expect(rpc).toHaveBeenCalledWith('get_trip_analysis', { profile_id: 'profile', trip_id: 'trip' });
});
test('hidden/missing analysis remains null', async () => {
  rpc.mockResolvedValue({ data: null, error: null });
  expect(await cloudTripAnalysis.getAnalysis('foreign-profile', 'foreign-trip')).toBeNull();
});
test.each(['read', 'replace'])(
  '%s failure remains an error rather than a fabricated result',
  async (operation) => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Permission denied', code: '42501' } });
    await expect(
      operation === 'read'
        ? cloudTripAnalysis.getAnalysis('profile', 'trip')
        : cloudTripAnalysis.replaceAnalysis(analysis),
    ).rejects.toThrow('Permission denied');
  },
);

test('reuses stored evidence and invalidates it after replacement', async () => {
  rpc.mockResolvedValue({ data: analysis, error: null });
  await cloudTripAnalysis.getAnalysis('profile', 'trip');
  await cloudTripAnalysis.getAnalysis('profile', 'trip');
  expect(rpc).toHaveBeenCalledTimes(1);
  await cloudTripAnalysis.replaceAnalysis(analysis);
  await cloudTripAnalysis.getAnalysis('profile', 'trip');
  expect(rpc).toHaveBeenCalledTimes(3);
});

test('pending analysis is checked again rather than cached as missing', async () => {
  rpc
    .mockResolvedValueOnce({ data: null, error: null })
    .mockResolvedValue({ data: analysis, error: null });
  expect(await cloudTripAnalysis.getAnalysis('profile', 'trip')).toBeNull();
  expect(await cloudTripAnalysis.getAnalysis('profile', 'trip')).toEqual(analysis);
});
