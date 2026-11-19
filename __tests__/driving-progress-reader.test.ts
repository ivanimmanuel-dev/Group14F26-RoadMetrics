import type { SupabaseClient } from '@supabase/supabase-js';
import { createDrivingProgressReader } from '@/storage/driving-progress-reader';
import { PROTOTYPE_ANALYSIS_POLICY } from '@/lib/driving-analysis';

const dates = { startDate: '2026-11-18', endDate: '2026-11-18' };
const row = { id: 'trip', driver_profile_id: 'driver', started_at: '2026-11-18T12:00:00Z',
  ended_at: '2026-11-18T12:10:00Z', source: 'gps', status: 'saved', is_example: false };
function query(data: unknown, error: { message: string } | null = null) {
  const chain: Record<string, jest.Mock> = {};
  for (const name of ['select', 'eq', 'order']) chain[name] = jest.fn(() => chain);
  chain.maybeSingle = jest.fn(async () => ({ data, error }));
  chain.range = jest.fn(async () => ({ data, error }));
  return chain;
}
function setup() {
  const owner = query({ id: 'driver' }), trips = query([row]);
  const client = { auth: { getSession: jest.fn(async () => ({ data: { session: { user: { id: 'owner' } } }, error: null })) },
    from: jest.fn().mockReturnValueOnce(owner).mockReturnValue(trips),
    rpc: jest.fn(async () => ({ data: { tripId: 'trip', driverProfileId: 'driver', policy: PROTOTYPE_ANALYSIS_POLICY,
      durationSeconds: 600, routeCoverage: 1, speedCoverage: 1, status: 'complete', score: 87, events: [], deductions: [] }, error: null })) };
  return { client, owner, trips, read: createDrivingProgressReader(client as unknown as SupabaseClient) };
}
test('actual reader checks owner and uses stored analysis with metadata-only trip requests', async () => {
  const { read, client, owner, trips } = setup(); const result = await read('driver', dates);
  expect(owner.eq.mock.calls).toEqual([['account_id', 'owner'], ['id', 'driver']]);
  expect(trips.eq.mock.calls).toEqual([['driver_profile_id', 'driver'], ['status', 'saved']]);
  expect(trips.select).toHaveBeenCalledWith('id, driver_profile_id, started_at, ended_at, source, status, is_example');
  expect(client.rpc).toHaveBeenCalledWith('get_trip_analysis', { profile_id: 'driver', trip_id: 'trip' });
  expect(result.selected.averageScore).toBe(87);
  expect(client.from.mock.calls).toEqual([['driver_profiles'], ['trips']]);
});
test('actual reader paginates ordered metadata beyond a hundred trips', async () => {
  const { read, trips } = setup();
  trips.range.mockResolvedValueOnce({ data: Array.from({ length: 100 }, (_, i) => ({ ...row, id: String(i), started_at: '2026-01-01T12:00:00Z' })), error: null })
    .mockResolvedValueOnce({ data: [], error: null });
  const result = await read('driver', dates);
  expect(trips.range.mock.calls).toEqual([[0, 99], [100, 199]]);
  expect(trips.order).toHaveBeenCalledWith('id'); expect(result.selected.tripCount).toBe(0);
});
test('a missing owned profile prevents metadata and analysis requests', async () => {
  const { read, owner, client } = setup(); owner.maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(read('foreign-driver', dates)).rejects.toThrow('owned by');
  expect(client.from).toHaveBeenCalledTimes(1); expect(client.rpc).not.toHaveBeenCalled();
});
test('metadata request failures reject rather than claiming an empty period', async () => {
  const { read, trips } = setup(); trips.range.mockResolvedValue({ data: null, error: { message: 'Network unavailable' } });
  await expect(read('driver', dates)).rejects.toThrow('Network unavailable');
});
