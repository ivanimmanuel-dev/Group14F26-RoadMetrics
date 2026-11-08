import {
  buildTripHistory,
  collectionNotices,
  filterTripHistory,
  groupByMonth,
  loadTripHistory,
  tripTitle,
} from '@/lib/trip-history';
import { loadTripWithStatistics } from '@/lib/trip-statistics';
import type { Trip, TripSample } from '@/types/trip';

const PROFILE = 'profile-1';

// Local-time dates, so the tests give the same result in any timezone.
const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour).toISOString();

function sample(sequence: number, overrides: Partial<TripSample> = {}): TripSample {
  return {
    sequence,
    observedAt: at(11, 2),
    latitude: 43.4,
    longitude: -80.5,
    speed: 10,
    speedUnit: 'm/s',
    source: 'gps',
    qualityFlags: [],
    ...overrides,
  };
}

function trip(id: string, startedAt: string | null, overrides: Partial<Trip> = {}): Trip {
  return {
    id,
    driverProfileId: PROFILE,
    startedAt,
    endedAt: startedAt === null ? null : new Date(Date.parse(startedAt) + 662_000).toISOString(),
    source: 'gps',
    status: 'saved',
    samples: [sample(0)],
    ...overrides,
  };
}

describe('trip history', () => {
  it('lists the newest trip first and puts trips without a start time last', () => {
    const rows = buildTripHistory([trip('old', at(9, 12)), trip('none', null), trip('new', at(11, 2))]);
    expect(rows.map(row => row.id)).toEqual(['new', 'old', 'none']);
  });

  it('keeps example trip label despite a fresh unique ID', () => {
    const [row] = buildTripHistory([trip('new-unique-id', at(11, 2), { isExample: true, source: 'csv' })]);
    expect(row.title).toBe('Example trip');
    expect(row.id).toBe('new-unique-id');
  });

  it('lists a trip once even if it is supplied twice', () => {
    const t = trip('a', at(11, 2));
    expect(buildTripHistory([t, { ...t }])).toHaveLength(1);
  });

  it('uses the shared statistics for duration and leaves the score empty', () => {
    const [row] = buildTripHistory([trip('a', at(11, 2))]);
    expect(row.durationSeconds).toBe(662);
    expect(row.score).toBeNull();
  });

  it('keeps an unknown duration as null', () => {
    const [row] = buildTripHistory([trip('a', at(11, 2), { endedAt: null })]);
    expect(row.durationSeconds).toBeNull();
  });

  it('filters by source and groups by month', () => {
    const rows = buildTripHistory([
      trip('nov', at(11, 2)),
      trip('sep', at(9, 12), { source: 'csv' }),
      trip('nov2', at(11, 1)),
    ]);
    expect(filterTripHistory(rows, 'csv').map(row => row.id)).toEqual(['sep']);
    expect(filterTripHistory(rows, 'all')).toHaveLength(3);
    expect(groupByMonth(rows).map(group => group.rows.length)).toEqual([2, 1]);
  });

  it('titles a trip by the time of day', () => {
    expect(tripTitle(at(11, 2, 9))).toBe('Morning drive');
    expect(tripTitle(at(11, 2, 15))).toBe('Afternoon drive');
    expect(tripTitle(at(11, 2, 20))).toBe('Evening drive');
    expect(tripTitle(null)).toBe('Trip');
  });

  it('returns an empty list for no trips and passes storage errors on', async () => {
    await expect(loadTripHistory(async () => [], PROFILE)).resolves.toEqual([]);
    const failure = new Error('storage unavailable');
    await expect(loadTripHistory(async () => { throw failure; }, PROFILE)).rejects.toBe(failure);
  });
});

describe('collection notices', () => {
  it('has none for a complete trip', () => {
    expect(collectionNotices(trip('a', at(11, 2)))).toEqual([]);
  });

  it('explains interruptions and missing data', () => {
    const interrupted = trip('a', at(11, 2), { status: 'interrupted' });
    expect(collectionNotices(interrupted).join(' ')).toMatch(/interrupted/);

    const empty = trip('a', at(11, 2), { samples: [] });
    expect(collectionNotices(empty).join(' ')).toMatch(/no readings/);

    const noLocation = trip('a', at(11, 2), { samples: [sample(0, { latitude: null, longitude: null })] });
    expect(collectionNotices(noLocation).join(' ')).toMatch(/route is unavailable/);

    const partial = trip('a', at(11, 2), { samples: [sample(0), sample(1, { speed: null })] });
    expect(collectionNotices(partial).join(' ')).toMatch(/missing/);
  });
});

describe('opening a trip with about 1,000 readings', () => {
  it('finishes well inside two seconds', async () => {
    const samples = Array.from({ length: 1000 }, (_, i) => sample(i, { speed: i % 40 }));
    const big = trip('big', at(11, 2), { samples });

    const started = Date.now();
    const result = await loadTripWithStatistics(async () => big, PROFILE, 'big');
    collectionNotices(result.trip);
    const elapsed = Date.now() - started;

    expect(result.statistics.maximumSpeedKmh).toBeCloseTo(39 * 3.6);
    expect(elapsed).toBeLessThan(2000);
  });
});
