import type { SupabaseClient } from '@supabase/supabase-js';
import { createDrivingProgressReader } from '@/storage/driving-progress-reader';
import { PROTOTYPE_ANALYSIS_POLICY } from '@/lib/driving-analysis';
import { invalidateReadCache } from '@/lib/read-cache';

const dates = { startDate: '2026-11-18', endDate: '2026-11-18' };
const row = {
  id: 'trip',
  driver_profile_id: 'driver',
  started_at: '2026-11-18T12:00:00Z',
  ended_at: '2026-11-18T12:10:00Z',
  source: 'gps',
  status: 'saved',
  is_example: false,
};
function query(data: unknown) {
  const chain: Record<string, jest.Mock> = {};
  for (const name of ['select', 'eq', 'order', 'in']) chain[name] = jest.fn(() => chain);
  chain.then = jest.fn((resolve) => Promise.resolve({ data, error: null }).then(resolve));
  chain.maybeSingle = jest.fn(async () => ({ data, error: null }));
  chain.range = jest.fn(async () => ({ data, error: null }));
  return chain;
}
function setup() {
  const owner = query({ id: 'driver' }),
    trips = query([row]);
  const analyses = query([
    {
      id: 'analysis',
      trip_id: 'trip',
      rule_snapshot: PROTOTYPE_ANALYSIS_POLICY,
      duration_seconds: 600,
      route_coverage: 1,
      speed_coverage: 1,
      status: 'complete',
      score: 87,
      deductions: [],
    },
  ]);
  const events = query([{ id: 'event', analysis_id: 'analysis', kind: 'braking' }]);
  const tables: Record<string, ReturnType<typeof query>> = {
    driver_profiles: owner,
    trips,
    trip_analysis: analyses,
    driving_events: events,
  };
  const client = {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: { user: { id: 'owner' } } },
        error: null,
      })),
    },
    from: jest.fn((name: string) => tables[name]),
    rpc: jest.fn(),
  };
  return {
    client,
    owner,
    trips,
    analyses,
    events,
    read: createDrivingProgressReader(client as unknown as SupabaseClient),
  };
}
beforeEach(() => invalidateReadCache());
afterEach(() => jest.useRealTimers());

test('batches stored analyses and event kinds without loading GPS or event evidence', async () => {
  const { read, client, owner, trips, analyses, events } = setup();
  const result = await read('driver', dates);
  expect(owner.eq.mock.calls).toEqual([
    ['account_id', 'owner'],
    ['id', 'driver'],
  ]);
  expect(trips.select).toHaveBeenCalledWith(
    'id, driver_profile_id, started_at, ended_at, source, status, is_example',
  );
  expect(analyses.in).toHaveBeenCalledWith('trip_id', ['trip']);
  expect(events.select).toHaveBeenCalledWith('id, analysis_id, kind');
  expect(client.rpc).not.toHaveBeenCalled();
  expect(result.selected.averageScore).toBe(87);
});

test('both presets share one recent snapshot and saves invalidate it', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-22T16:00:00Z'));
  const { read, client } = setup();
  await read('driver', { startDate: '2026-11-16', endDate: '2026-11-22' });
  const count = client.from.mock.calls.length;
  await read('driver', { startDate: '2026-10-24', endDate: '2026-11-22' });
  expect(client.from).toHaveBeenCalledTimes(count);
  invalidateReadCache();
  await read('driver', dates);
  expect(client.from.mock.calls.length).toBeGreaterThan(count);
});

test('paginates metadata beyond a hundred trips', async () => {
  const { read, trips } = setup();
  trips.range
    .mockResolvedValueOnce({
      data: Array.from({ length: 100 }, (_, i) => ({
        ...row,
        id: String(i),
        started_at: '2026-01-01T12:00:00Z',
      })),
      error: null,
    })
    .mockResolvedValueOnce({ data: [], error: null });
  const result = await read('driver', dates);
  expect(trips.range.mock.calls).toEqual([
    [0, 99],
    [100, 199],
  ]);
  expect(result.selected.tripCount).toBe(0);
});

test('paginates event kinds beyond the server row limit', async () => {
  const { read, events } = setup();
  events.range
    .mockResolvedValueOnce({
      data: Array.from({ length: 1000 }, () => ({ analysis_id: 'analysis', kind: 'braking' })),
      error: null,
    })
    .mockResolvedValueOnce({ data: [], error: null });
  await read('driver', dates);
  expect(events.range.mock.calls).toEqual([
    [0, 999],
    [1000, 1999],
  ]);
});

test('missing owned profile prevents subsequent requests', async () => {
  const { read, owner, client } = setup();
  owner.maybeSingle.mockResolvedValue({ data: null, error: null });
  await expect(read('foreign-driver', dates)).rejects.toThrow('owned by');
  expect(client.from).toHaveBeenCalledTimes(1);
});

test('network failures reject and can be retried', async () => {
  const { read, trips } = setup();
  trips.range.mockResolvedValueOnce({ data: null, error: { message: 'Network unavailable' } });
  await expect(read('driver', dates)).rejects.toThrow('Network unavailable');
  expect((await read('driver', dates)).selected.averageScore).toBe(87);
});

test('a changed account cannot receive an in-flight result', async () => {
  const { read, client } = setup();
  client.auth.getSession
    .mockResolvedValueOnce({ data: { session: { user: { id: 'owner' } } }, error: null })
    .mockResolvedValue({ data: { session: { user: { id: 'other' } } }, error: null });
  await expect(read('driver', dates)).rejects.toThrow('changed while loading');
});
