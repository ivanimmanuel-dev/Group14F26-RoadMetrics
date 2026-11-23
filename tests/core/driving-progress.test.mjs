import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDrivingProgress,
  loadDrivingProgress,
  progressPeriods,
} from '../../src/lib/driving-progress.ts';
import { PROTOTYPE_ANALYSIS_POLICY } from '../../src/lib/driving-analysis.ts';

const dates = { startDate: '2026-11-18', endDate: '2026-11-18' };
function entry(id, startedAt, score, options = {}) {
  const trip = {
    id,
    driverProfileId: 'driver',
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + 600_000).toISOString(),
    source: 'gps',
    status: 'saved',
    ...options.trip,
  };
  const events = Array.from({ length: options.eventCount ?? 0 }, () => ({
    kind: 'braking',
    startedAt,
    endedAt: trip.endedAt,
    ruleVersion: 'prototype-v1',
    threshold: 3,
    peakValue: 4,
    unit: 'm/s²',
    intervals: [],
  }));
  const analysis =
    score === null
      ? null
      : {
          tripId: id,
          driverProfileId: 'driver',
          policy: PROTOTYPE_ANALYSIS_POLICY,
          durationSeconds: 600,
          routeCoverage: 0.8,
          speedCoverage: 0.5,
          status: 'complete',
          score,
          events,
          deductions: [],
          ...options.analysis,
        };
  return { trip, analysis };
}
const calculate = (entries) => calculateDrivingProgress(entries, 'driver', dates);
test('equal calendar periods cross month/year boundaries without overlapping', () => {
  assert.deepEqual(progressPeriods({ startDate: '2026-01-01', endDate: '2026-01-07' }), {
    timeZone: 'America/Toronto',
    selected: { startDate: '2026-01-01', endDate: '2026-01-07', dayCount: 7 },
    previous: { startDate: '2025-12-25', endDate: '2025-12-31', dayCount: 7 },
  });
});
test('stored scores, zero, missing results and duration-weighted coverage have separate denominators', () => {
  const rows = [
    entry('a', '2026-11-18T12:00:00Z', 80, { eventCount: 2 }),
    entry('b', '2026-11-18T13:00:00Z', 0, {
      eventCount: 1,
      analysis: { durationSeconds: 1200, speedCoverage: 1 },
    }),
    entry('missing', '2026-11-18T14:00:00Z', null),
    entry('prior', '2026-11-17T12:00:00Z', 60),
  ];
  const before = structuredClone(rows),
    result = calculate(rows);
  assert.equal(result.selected.tripCount, 3);
  assert.equal(result.selected.scoredTripCount, 2);
  assert.equal(result.selected.averageScore, 40);
  assert.equal(result.selected.missingAnalysisTripCount, 1);
  assert.equal(result.selected.eventCounts.braking, 3);
  assert.equal(result.selected.recordedDurationSeconds, 1800);
  assert.equal(result.selected.speed.coveredSeconds, 1500);
  assert.equal(result.selected.speed.coverage, 1500 / 1800);
  assert.equal(result.averageScoreChange, -20);
  assert.equal(result.comparable, true);
  assert.deepEqual(rows, before);
});
test('Toronto midnight boundaries include both display dates, independent of UTC calendar dates', () => {
  const result = calculate([
    entry('prior', '2026-11-18T04:59:59Z', 50),
    entry('start', '2026-11-18T05:00:00Z', 70),
    entry('end', '2026-11-19T04:59:59Z', 90),
    entry('after', '2026-11-19T05:00:00Z', 100),
  ]);
  assert.equal(result.selected.tripCount, 2);
  assert.equal(result.previous.tripCount, 1);
  assert.equal(result.selected.averageScore, 80);
  assert.equal(result.averageScoreChange, 30);
});
test('spring-forward and fall-back days remain one calendar day with both repeated hours included', () => {
  for (const [date, starts] of [
    ['2026-03-08', ['2026-03-08T06:30:00Z', '2026-03-08T07:30:00Z']],
    ['2026-11-01', ['2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z']],
  ]) {
    const result = calculateDrivingProgress(
      starts.map((time, i) => entry(String(i), time, 80)),
      'driver',
      { startDate: date, endDate: date },
    );
    assert.equal(result.selected.dayCount, 1);
    assert.equal(result.selected.tripCount, 2);
  }
});
test('empty, missing and insufficient analyses are not zero scores or evidence of improvement', () => {
  const empty = calculate([]);
  assert.equal(empty.selected.averageScore, null);
  assert.equal(empty.selected.eventCounts, null);
  assert.equal(empty.comparisonUnavailableReason, 'empty-period');
  const result = calculate(
    [
      entry('missing', '2026-11-18T12:00:00Z', null),
      entry('short', '2026-11-18T13:00:00Z', null),
      entry('prior', '2026-11-17T12:00:00Z', 70),
    ].map((row) =>
      row.trip.id === 'short'
        ? {
            ...row,
            analysis: {
              ...entry('short', row.trip.startedAt, 0).analysis,
              status: 'insufficient-data',
              score: null,
              reason: 'short-trip',
            },
          }
        : row,
    ),
  );
  assert.equal(result.selected.averageScore, null);
  assert.equal(result.selected.insufficientTripCount, 1);
  assert.equal(result.selected.missingAnalysisTripCount, 1);
  assert.equal(result.averageScoreChange, null);
  assert.equal(result.comparisonUnavailableReason, 'no-scored-trips');
});
test('imported examples remain identifiable and cannot change real scores/events', () => {
  const result = calculate([
    entry('example', '2026-11-18T12:00:00Z', 100, {
      eventCount: 8,
      trip: { isExample: true, source: 'csv' },
    }),
  ]);
  assert.equal(result.selected.tripCount, 1);
  assert.equal(result.selected.exampleTripCount, 1);
  assert.equal(result.selected.importedTripCount, 1);
  assert.equal(result.selected.status, 'examples-only');
  assert.equal(result.selected.averageScore, null);
  assert.equal(result.selected.eventCounts, null);
});
test('different versions or changed parameters under the same version block score comparison', () => {
  for (const policy of [
    { ...PROTOTYPE_ANALYSIS_POLICY, version: 'v2' },
    { ...PROTOTYPE_ANALYSIS_POLICY, speedThresholdKmh: 90 },
  ]) {
    const result = calculate([
      entry('a', '2026-11-18T12:00:00Z', 90, { analysis: { policy } }),
      entry('b', '2026-11-17T12:00:00Z', 70),
    ]);
    assert.equal(result.selected.averageScore, 90);
    assert.equal(result.comparisonUnavailableReason, 'different-rules');
    assert.equal(result.averageScoreChange, null);
  }
});
test('invalid dates/zones are rejected and undated/unsaved/duplicate trips are handled explicitly', () => {
  for (const range of [
    { startDate: '2026-02-30', endDate: '2026-03-01' },
    { startDate: '2026-11-19', endDate: '2026-11-18' },
    { ...dates, timeZone: 'Not/AZone' },
  ]) {
    assert.throws(() => progressPeriods(range));
  }
  const normal = entry('a', '2026-11-18T12:00:00Z', 80);
  const result = calculate([
    normal,
    normal,
    entry('unsaved', '2026-11-18T12:00:00Z', 100, { trip: { status: 'recording' } }),
    entry('undated', '2026-11-18T12:00:00Z', null, { trip: { startedAt: null } }),
  ]);
  assert.equal(result.selected.tripCount, 1);
  assert.equal(result.undatedTripCount, 1);
});
function loader(overrides = {}) {
  const rows = [
    entry('current', '2026-11-18T12:00:00Z', 83),
    entry('prior', '2026-11-17T12:00:00Z', 79),
    entry('old', '2026-01-01T12:00:00Z', 100),
  ];
  const fetched = [];
  return {
    fetched,
    deps: {
      currentOwner: async () => 'owner',
      ownsProfile: async () => true,
      listTrips: async () => rows.map((row) => row.trip),
      getAnalysis: async (_profile, id) => {
        fetched.push(id);
        return rows.find((row) => row.trip.id === id).analysis;
      },
      ...overrides,
    },
  };
}
test('loader reads current stored results only for the relevant periods, with no score recalculation', async () => {
  const { deps, fetched } = loader();
  const result = await loadDrivingProgress(deps, 'driver', dates);
  assert.deepEqual(fetched.sort(), ['current', 'prior']);
  assert.equal(result.selected.averageScore, 83);
  assert.equal(result.averageScoreChange, 4);
});
test('loader rejects foreign profiles before trip reads and discards results after account switches', async () => {
  const foreign = loader({
    ownsProfile: async () => false,
    listTrips: async () => {
      throw Error('Must not read trips');
    },
  });
  await assert.rejects(loadDrivingProgress(foreign.deps, 'driver', dates), /owned by/);
  let checks = 0;
  const switched = loader({ currentOwner: async () => (++checks === 1 ? 'owner' : 'other-owner') });
  await assert.rejects(loadDrivingProgress(switched.deps, 'driver', dates), /account changed/);
});
test('stored identity mismatches and retrieval errors fail instead of fabricating progress', async () => {
  const mismatch = loader({
    getAnalysis: async () => ({ ...entry('wrong', '2026-11-18T12:00:00Z', 99).analysis }),
  });
  await assert.rejects(loadDrivingProgress(mismatch.deps, 'driver', dates), /does not match/);
  const failed = loader({
    getAnalysis: async () => {
      throw Error('offline');
    },
  });
  await assert.rejects(loadDrivingProgress(failed.deps, 'driver', dates), /offline/);
});
