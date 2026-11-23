import { buildTripRoute } from '@/lib/trip-route';
import type { Trip, TripSample } from '@/types/trip';

const START = Date.UTC(2026, 10, 2, 15, 0, 0);

function sample(sequence: number, secondsFromStart: number, overrides: Partial<TripSample> = {}): TripSample {
  return {
    sequence,
    observedAt: new Date(START + secondsFromStart * 1000).toISOString(),
    latitude: 43.45 + sequence * 0.001,
    longitude: -80.49 + sequence * 0.001,
    speed: 10,
    speedUnit: 'm/s',
    source: 'gps',
    qualityFlags: [],
    ...overrides,
  };
}

function trip(samples: TripSample[], interruptions: Trip['interruptions'] = []): Trip {
  return {
    id: 'trip-1',
    driverProfileId: 'profile-1',
    startedAt: new Date(START).toISOString(),
    endedAt: new Date(START + 60_000).toISOString(),
    source: 'gps',
    status: 'saved',
    interruptions,
    samples,
  };
}

describe('buildTripRoute', () => {
  it('joins continuous readings into one line', () => {
    const route = buildTripRoute(trip([sample(1, 0), sample(2, 1), sample(3, 2)]));

    expect(route.segments).toHaveLength(1);
    expect(route.segments[0]).toHaveLength(3);
    expect(route.points).toHaveLength(3);
    expect(route.hasGaps).toBe(false);
  });

  it('starts a new line after a collection gap', () => {
    const route = buildTripRoute(trip([sample(1, 0), sample(2, 1), sample(3, 30), sample(4, 31)]));

    expect(route.segments).toHaveLength(2);
    expect(route.segments.map(segment => segment.length)).toEqual([2, 2]);
    expect(route.hasGaps).toBe(true);
  });

  it('does not draw through readings without a valid location', () => {
    const route = buildTripRoute(trip([
      sample(1, 0),
      sample(2, 1),
      sample(3, 2, { latitude: null, longitude: null }),
      sample(4, 3),
      sample(5, 4),
    ]));

    expect(route.segments).toHaveLength(2);
    expect(route.points).toHaveLength(4);
  });

  it('starts a new line after an interruption', () => {
    const route = buildTripRoute(trip(
      [sample(1, 0), sample(2, 1), sample(3, 2), sample(4, 3)],
      [{ startedAt: new Date(START + 1500).toISOString(), endedAt: new Date(START + 1800).toISOString(), reason: 'permission' }],
    ));

    expect(route.segments).toHaveLength(2);
  });

  it('returns no route when there are fewer than two usable readings', () => {
    expect(buildTripRoute(trip([])).points).toEqual([]);
    expect(buildTripRoute(trip([sample(1, 0)])).points).toEqual([]);
    expect(buildTripRoute(trip([
      sample(1, 0, { latitude: null, longitude: null }),
      sample(2, 1, { latitude: null, longitude: null }),
    ])).points).toEqual([]);
  });

  it('counts the readings that have a location', () => {
    expect(buildTripRoute(trip([])).locatedReadings).toBe(0);
    expect(buildTripRoute(trip([sample(1, 0)])).locatedReadings).toBe(1);
    expect(buildTripRoute(trip([
      sample(1, 0, { latitude: null, longitude: null }),
      sample(2, 1),
      sample(3, 2, { latitude: null, longitude: null }),
    ])).locatedReadings).toBe(1);
  });
});
