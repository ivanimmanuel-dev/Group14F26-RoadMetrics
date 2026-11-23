import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDrivingProgress,
  loadDrivingProgress,
  progressPeriods,
} from '../../src/lib/driving-progress.ts';
import { PROTOTYPE_ANALYSIS_POLICY } from '../../src/lib/driving-analysis.ts';

const dates = { startDate: '2026-11-18', endDate: '2026-11-18', timeZone: 'America/Toronto' };
function saved(id, start, seconds, score, options = {}) {
  const trip = {
    id,
    driverProfileId: options.driver ?? 'driver',
    status: 'saved',
    source: 'gps',
    startedAt: start,
    endedAt: new Date(Date.parse(start) + seconds * 1000).toISOString(),
    ...options.trip,
  };
  const analysis = options.missing
    ? null
    : {
        tripId: id,
        driverProfileId: trip.driverProfileId,
        policy: PROTOTYPE_ANALYSIS_POLICY,
        durationSeconds: seconds,
        routeCoverage: options.route ?? 1,
        speedCoverage: options.speed ?? 1,
        status: score === null ? 'insufficient-data' : 'complete',
        score,
        ...(score === null ? { reason: 'short-trip' } : { deductions: [] }),
        events: (options.events ?? []).map((kind) => ({
          kind,
          startedAt: start,
          endedAt: trip.endedAt,
          ruleVersion: 'prototype-v1',
          threshold: 1,
          peakValue: 2,
          unit: 'm/s²',
          intervals: [],
        })),
      };
  return { trip, analysis };
}
const known = () => [
  saved('first', '2026-11-18T05:00:00.000Z', 600, 80, {
    route: 0.8,
    speed: 0.5,
    events: ['acceleration', 'braking', 'braking'],
  }),
  saved('zero', '2026-11-18T17:00:00.000Z', 1200, 0, { route: 0.5, events: ['speed-threshold'] }),
  saved('real-csv', '2026-11-19T04:59:59.999Z', 300, 100, { trip: { source: 'csv' } }),
  saved('short', '2026-11-18T20:00:00.000Z', 60, null, {
    route: 0,
    speed: 0.1,
    events: ['braking'],
  }),
  saved('missing', '2026-11-18T21:00:00.000Z', 120, null, { missing: true }),
  saved('example', '2026-11-18T22:00:00.000Z', 662, 100, {
    trip: { source: 'csv', isExample: true },
    events: ['braking'],
  }),
  saved('prior-first', '2026-11-17T05:00:00.000Z', 600, 60),
  saved('prior-last', '2026-11-18T04:59:59.999Z', 600, 40),
  saved('before', '2026-11-17T04:59:59.999Z', 600, 100),
  saved('after', '2026-11-19T05:00:00.000Z', 600, 100),
  saved('incomplete', '2026-11-18T12:00:00.000Z', 600, 100, { trip: { status: 'saving' } }),
];

test('known saved-result acceptance reconciles scores, every event kind, durations and coverage denominators', () => {
  const rows = known(),
    original = structuredClone(rows);
  const result = calculateDrivingProgress(rows, 'driver', dates),
    selected = result.selected;
  assert.deepEqual(
    [
      selected.tripCount,
      selected.realTripCount,
      selected.exampleTripCount,
      selected.importedTripCount,
    ],
    [6, 5, 1, 2],
  );
  assert.deepEqual(
    [
      selected.scoredTripCount,
      selected.analysedTripCount,
      selected.missingAnalysisTripCount,
      selected.insufficientTripCount,
    ],
    [3, 4, 1, 1],
  );
  assert.equal(selected.averageScore, 60);
  assert.equal(result.previous.averageScore, 50);
  assert.equal(result.previous.tripCount, 2);
  assert.equal(result.averageScoreChange, 10);
  assert.deepEqual(selected.eventCounts, { acceleration: 1, braking: 3, 'speed-threshold': 1 });
  assert.equal(selected.recordedDurationSeconds, 2280);
  assert.equal(selected.route.durationSeconds, 2160);
  assert.equal(selected.route.coveredSeconds, 1380);
  assert.equal(selected.route.coverage, 1380 / 2160);
  assert.equal(selected.speed.coveredSeconds, 1806);
  assert.equal(selected.speed.coverage, 1806 / 2160);
  assert.deepEqual(rows, original);
  for (const field of ['samples', 'latitude', 'longitude', 'intervals', 'deductions'])
    assert.ok(!JSON.stringify(result).includes('"' + field + '"'));
});

test('leap-day periods and a fractional-offset timezone use inclusive local dates', () => {
  const periods = progressPeriods({ startDate: '2024-02-29', endDate: '2024-03-01' });
  assert.deepEqual(periods.previous, {
    startDate: '2024-02-27',
    endDate: '2024-02-28',
    dayCount: 2,
  });
  const rows = [
    '2026-11-17T18:14:59.999Z',
    '2026-11-17T18:15:00.000Z',
    '2026-11-18T18:14:59.999Z',
    '2026-11-18T18:15:00.000Z',
  ].map((start, i) => saved(String(i), start, 600, [20, 60, 80, 100][i]));
  const result = calculateDrivingProgress(rows, 'driver', { ...dates, timeZone: 'Asia/Kathmandu' });
  assert.equal(result.selected.averageScore, 70);
  assert.equal(result.selected.tripCount, 2);
  assert.equal(result.previous.averageScore, 20);
  assert.equal(result.averageScoreChange, 50);
});

test('a fresh progress load reflects a replaced stored score without recalculating it from events', async () => {
  const rows = known(),
    analyses = new Map(rows.map((row) => [row.trip.id, row.analysis]));
  const calls = [];
  const deps = {
    currentOwner: async () => 'owner',
    ownsProfile: async () => true,
    listTrips: async () => rows.map((row) => row.trip),
    getAnalysis: async (profile, id) => {
      calls.push([profile, id]);
      return analyses.get(id);
    },
  };
  assert.equal((await loadDrivingProgress(deps, 'driver', dates)).selected.averageScore, 60);
  analyses.set('first', { ...analyses.get('first'), score: 95 });
  const refreshed = await loadDrivingProgress(deps, 'driver', dates);
  assert.equal(refreshed.selected.averageScore, 65);
  assert.equal(refreshed.averageScoreChange, 15);
  assert.deepEqual(refreshed.selected.eventCounts, {
    acceleration: 1,
    braking: 3,
    'speed-threshold': 1,
  });
  assert.ok(calls.some(([, id]) => id === 'missing'));
  assert.ok(!calls.some(([, id]) => ['example', 'incomplete', 'before', 'after'].includes(id)));
});

test('driver changes load only that driver and never carry a previous driver score into an empty period', async () => {
  const rows = [
    saved('a', '2026-11-18T12:00:00Z', 600, 20),
    saved('b', '2026-11-18T12:00:00Z', 600, 90, { driver: 'second' }),
  ];
  const calls = [];
  const deps = {
    currentOwner: async () => 'owner',
    ownsProfile: async (_owner, driver) => ['driver', 'second', 'empty'].includes(driver),
    listTrips: async (driver) =>
      rows.filter((row) => row.trip.driverProfileId === driver).map((row) => row.trip),
    getAnalysis: async (driver, id) => {
      calls.push([driver, id]);
      return rows.find((row) => row.trip.id === id).analysis;
    },
  };
  assert.equal((await loadDrivingProgress(deps, 'driver', dates)).selected.averageScore, 20);
  assert.equal((await loadDrivingProgress(deps, 'second', dates)).selected.averageScore, 90);
  const empty = await loadDrivingProgress(deps, 'empty', dates);
  assert.equal(empty.selected.averageScore, null);
  assert.equal(empty.selected.eventCounts, null);
  assert.deepEqual(calls, [
    ['driver', 'a'],
    ['second', 'b'],
  ]);
});

test('same-period mixed policies, invalid complete scores and unknown durations remain explicit', () => {
  const rows = known().slice(0, 3);
  rows[0].analysis = { ...rows[0].analysis, score: 101 };
  rows[1].analysis = {
    ...rows[1].analysis,
    policy: { ...PROTOTYPE_ANALYSIS_POLICY, brakingThresholdMps2: 7 },
  };
  rows[2].trip.endedAt = null;
  const result = calculateDrivingProgress(rows, 'driver', dates);
  assert.equal(result.selected.invalidScoreTripCount, 1);
  assert.equal(result.selected.averageScore, 50);
  assert.equal(result.selected.unknownDurationTripCount, 1);
  assert.equal(result.selected.recordedDurationSeconds, 1800);
  assert.equal(result.selected.mixedRules, true);
  assert.equal(result.averageScoreChange, null);
});
