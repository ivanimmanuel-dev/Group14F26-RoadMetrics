import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { analyzeTrip } from '../src/lib/driving-analysis.ts';
import { calculateTripStatistics } from '../src/lib/trip-statistics.ts';
import { createLocalTripStore } from '../src/lib/local-trip-store.ts';
import { startSavedTripAnalysis } from '../src/storage/saved-trip-analysis.ts';

const fixtureUrl = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2]))
  : new URL('../src/fixtures/csv-test-trip.ts', import.meta.url);
let createCsvTestTrip;
try {
  ({ createCsvTestTrip } = await import(fixtureUrl.href));
} catch (error) {
  throw new Error('Could not load the CSV fixture. Check the module path.', { cause: error });
}
const trip = createCsvTestTrip({ id: 'csv-repeatability-check', driverProfileId: 'test-driver' });
const before = structuredClone(trip);
const first = analyzeTrip(trip),
  second = analyzeTrip(trip);
assert.deepEqual(second, first); // Compare the full result.
assert.deepEqual(trip, before);
assert.equal(trip.samples.length, 622);
assert.deepEqual(calculateTripStatistics(trip), { durationSeconds: 662, maximumSpeedKmh: 83.7 });
assert.equal(first.policy.version, 'prototype-v1');
assert.equal(first.status, 'complete');
assert.equal(first.durationSeconds, 662);
assert.equal(first.routeCoverage, 1);
assert.equal(first.speedCoverage, 1);
assert.equal(first.score, 96);
assert.deepEqual(
  first.events.map((e) => [
    e.kind,
    e.intervals[0].fromSequence,
    e.intervals.at(-1).toSequence,
    e.intervals.length,
    e.peakValue,
  ]),
  [['speed-threshold', 175, 186, 11, 83.7]],
);
assert.deepEqual(
  first.deductions.map((d) => [d.kind, d.eventCount, d.deductedPoints]),
  [
    ['acceleration', 0, 0],
    ['braking', 0, 0],
    ['speed-threshold', 1, 4],
  ],
);
assert.equal(first.score + first.deductions.reduce((sum, d) => sum + d.deductedPoints, 0), 100);

// Check serialization and repeated analysis with an in-memory store.
const disk = new Map(),
  results = new Map();
const storage = {
  async getItem(key) {
    return disk.get(key) ?? null;
  },
  async setItem(key, value) {
    disk.set(key, value);
  },
  async getAllKeys() {
    return [...disk.keys()];
  },
};
await createLocalTripStore(storage).saveTrip(trip);
function reopenedAdapter() {
  const local = createLocalTripStore(storage);
  return {
    getTrip: (profile, id) => local.getTrip(profile, id),
    async replaceAnalysis(analysis) {
      results.set(analysis.tripId, JSON.stringify(analysis));
    },
  };
}
for (let attempt = 0; attempt < 2; attempt++) {
  const run = startSavedTripAnalysis(reopenedAdapter(), trip.driverProfileId, trip.id);
  assert.equal(run.status, 'pending');
  assert.deepEqual(await run.completion, first);
  assert.deepEqual(JSON.parse(results.get(trip.id)), first);
}
assert.equal(results.size, 1);
assert.deepEqual(
  await createLocalTripStore(storage).getTrip(trip.driverProfileId, trip.id),
  before,
);
console.log(
  JSON.stringify(
    {
      ruleVersion: first.policy.version,
      readings: trip.samples.length,
      durationSeconds: first.durationSeconds,
      routeCoverage: first.routeCoverage,
      speedCoverage: first.speedCoverage,
      eventCounts: first.deductions.map((d) => ({ kind: d.kind, count: d.eventCount })),
      score: first.score,
      deductedPoints: 4,
      repeatedResultsIdentical: true,
      controlledSaveAndReopenIdentical: true,
      currentResults: results.size,
      sourceUnchanged: true,
    },
    null,
    2,
  ),
);
