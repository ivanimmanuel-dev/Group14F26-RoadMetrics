import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTrip, detectDrivingEvents } from '../../src/lib/driving-analysis.ts';
import { validateTripQuality } from '../../src/lib/trip-quality.ts';

const base = Date.parse('2026-11-11T12:00:00Z');
const at = (seconds) => new Date(base + seconds * 1000).toISOString();

function trip(speeds, times = speeds.map((_, index) => index), duration = times.at(-1)) {
  return {
    id: 'trip',
    driverProfileId: 'driver',
    source: 'gps',
    status: 'saved',
    startedAt: at(0),
    endedAt: duration === undefined ? null : at(duration),
    samples: speeds.map((speed, sequence) => ({
      sequence,
      observedAt: at(times[sequence]),
      latitude: 43,
      longitude: -80,
      speed,
      speedUnit: 'm/s',
      source: 'gps',
      qualityFlags: [],
    })),
  };
}

const events = (input) => detectDrivingEvents(validateTripQuality(input));

test('acceleration includes equality, groups a run and retains its evidence', () => {
  const input = trip([0, 2.9, 3, 6, 9, 12]);
  const before = structuredClone(input);
  const result = events(input);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0], {
    kind: 'acceleration',
    startedAt: at(2),
    endedAt: at(5),
    ruleVersion: 'prototype-v1',
    unit: 'm/s²',
    threshold: 3,
    peakValue: 3,
    intervals: [2, 3, 4].map((index) => ({
      fromSequence: index,
      toSequence: index + 1,
      startedAt: at(index),
      endedAt: at(index + 1),
      startSpeedMps: input.samples[index].speed,
      endSpeedMps: input.samples[index + 1].speed,
      value: 3,
    })),
  });
  assert.deepEqual(input, before);
});

test('braking keeps the most negative acceleration and excludes gentler intervals', () => {
  const result = events(trip([20, 17.1, 17, 14, 10]));
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, 'braking');
  assert.equal(result[0].startedAt, at(2));
  assert.equal(result[0].peakValue, -4);
});

test('configured speed requires two intervals strictly above the threshold at both ends', () => {
  const input = trip([79, 80, 81, 82, 83, 80]);
  for (const sample of input.samples) sample.speedUnit = 'km/h';
  const result = events(input);
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, 'speed-threshold');
  assert.equal(result[0].threshold, 80);
  assert.equal(result[0].unit, 'km/h');
  assert.equal(result[0].startedAt, at(2));
  assert.equal(result[0].endedAt, at(4));
  assert.equal(result[0].peakValue, 83);
});

test('an isolated qualifying interval does not form an episode', () => {
  assert.deepEqual(events(trip([0, 4, 4, 8])), []);
});

test('mixed speed units qualify at the same acceleration boundary', () => {
  const input = trip([0, 10.8, 6, 32.4]);
  input.samples[1].speedUnit = 'km/h';
  input.samples[3].speedUnit = 'km/h';
  const result = events(input);
  assert.equal(result.length, 1);
  assert.equal(result[0].intervals.length, 3);
});

test('kilometres per hour meet the inclusive acceleration and braking cutoffs', () => {
  const acceleration = trip([0.3, 11.1, 21.9]);
  const braking = trip([21.9, 11.1, 0.3]);
  for (const input of [acceleration, braking]) {
    for (const sample of input.samples) sample.speedUnit = 'km/h';
  }

  assert.deepEqual(
    events(acceleration).map((event) => event.kind),
    ['acceleration'],
  );
  assert.deepEqual(
    events(braking).map((event) => event.kind),
    ['braking'],
  );
});

test('kilometres per hour just below the acceleration and braking cutoffs stay out', () => {
  const acceleration = trip([0.3, 11.099999, 21.899998]);
  const braking = trip([21.899998, 11.099999, 0.3]);
  for (const input of [acceleration, braking]) {
    for (const sample of input.samples) sample.speedUnit = 'km/h';
  }

  assert.deepEqual(events(acceleration), []);
  assert.deepEqual(events(braking), []);
});

test('gaps, interruptions, non-positive elapsed time and unavailable speed split episodes', () => {
  const gap = trip([0, 3, 6, 0, 3, 6], [0, 1, 2, 13, 14, 15]);
  assert.deepEqual(
    events(gap).map((event) => event.startedAt),
    [at(0), at(13)],
  );
  const interrupted = trip([0, 3, 6, 9, 12, 15]);
  interrupted.interruptions = [{ startedAt: at(2.1), endedAt: at(2.9), reason: 'background' }];
  assert.deepEqual(
    events(interrupted).map((event) => event.startedAt),
    [at(0), at(3)],
  );
  const duplicate = trip([0, 3, 6, 9, 12, 15], [0, 1, 2, 2, 3, 4]);
  assert.deepEqual(
    events(duplicate).map((event) => event.startedAt),
    [at(0), at(2)],
  );
  assert.deepEqual(events(trip([0, 3, null, 9, 12])), []);
});

test('deductions reconcile to 83 for two acceleration episodes and one braking episode', () => {
  const speeds = [0, 3, 6, 6, 9, 12, 9, 6, ...Array(53).fill(6)];
  const input = trip(speeds);
  const result = analyzeTrip(input);
  assert.equal(result.status, 'complete');
  assert.equal(result.score, 83);
  assert.equal(result.speedCoverage, 1);
  assert.deepEqual(
    result.deductions.map((d) => [d.eventCount, d.deductedPoints]),
    [
      [2, 10],
      [1, 7],
      [0, 0],
    ],
  );
  assert.deepEqual(analyzeTrip(input), result);
});

test('the score reaches zero without deducting more than the available points', () => {
  const input = trip(Array.from({ length: 73 }, (_, index) => [0, 3, 6, 3][index % 4]));
  const result = analyzeTrip(input);
  assert.equal(result.status, 'complete');
  assert.equal(result.score, 0);
  assert.equal(
    result.deductions.reduce((sum, d) => sum + d.deductedPoints, 0),
    100,
  );
});

test('a complete trip with no events keeps 100, including at the duration and coverage boundaries', () => {
  const input = trip(Array(43).fill(0), undefined, 60);
  const result = analyzeTrip(input);
  assert.equal(result.speedCoverage, 0.7);
  assert.equal(result.status, 'complete');
  assert.equal(result.score, 100);
  assert.deepEqual(result.events, []);
});

test('short, missing-speed and invalid-duration trips have distinct reasons and no score', () => {
  const short = analyzeTrip(trip([0, 0], [0, 10]));
  assert.equal(short.reason, 'short-trip');
  assert.equal(short.score, null);
  const input = trip(Array(7).fill(null), [0, 10, 20, 30, 40, 50, 60]);
  const missing = analyzeTrip(input);
  assert.equal(missing.routeCoverage, 1);
  assert.equal(missing.speedCoverage, 0);
  assert.equal(missing.reason, 'low-speed-coverage');
  assert.equal(missing.score, null);
  input.endedAt = null;
  assert.equal(analyzeTrip(input).reason, 'invalid-duration');
});

test('usable speed coverage clips intervals and counts overlaps once', () => {
  const input = trip([0, 0, 0, 0, 0], [-5, 5, 2, 12, 22], 20);
  const quality = validateTripQuality(input);
  assert.equal(quality.speedCoverage, 1);
  assert.equal(quality.coveredSeconds, 20);
});
