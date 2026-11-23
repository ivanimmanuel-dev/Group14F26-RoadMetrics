import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTripQuality } from '../../src/lib/trip-quality.ts';
const base = Date.parse('2026-11-08T12:00:00Z');
function trip(times) {
  return {
    id: 't',
    driverProfileId: 'p',
    source: 'gps',
    status: 'saved',
    startedAt: new Date(base).toISOString(),
    endedAt: new Date(base + 20000).toISOString(),
    samples: times.map((t, sequence) => ({
      sequence,
      observedAt: new Date(base + t * 1000).toISOString(),
      latitude: 43,
      longitude: -80,
      speed: 0,
      speedUnit: 'm/s',
      source: 'gps',
      qualityFlags: [],
    })),
  };
}
test('10-second boundary is continuous and full coverage has eligible acceleration intervals', () => {
  const t = trip([0, 10, 20]);
  const q = validateTripQuality(t);
  assert.equal(q.coverage, 1);
  assert.equal(q.gaps.length, 0);
  assert.ok(q.intervals.every((i) => i.accelerationEligible));
});
test('over 10 seconds is a gap and not eligible for routes or acceleration', () => {
  const q = validateTripQuality(trip([0, 10.001, 20]));
  assert.equal(q.gaps.length, 1);
  assert.equal(q.intervals[0].accelerationEligible, false);
  assert.equal(q.coveredSeconds, 9.999);
});
test('duplicate and reversed timestamps never yield eligible acceleration intervals', () => {
  const q = validateTripQuality(trip([10, 10, 0]));
  assert.ok(q.intervals.every((i) => !i.accelerationEligible));
  assert.equal(q.coverage, 0);
});
test('invalid coordinates, missing speed and interruptions retain source observations', () => {
  const t = trip([0, 5, 10]);
  t.samples[0].latitude = 91;
  t.samples[1].speed = null;
  t.interruptions = [
    { startedAt: new Date(base + 6000).toISOString(), endedAt: null, reason: 'background' },
  ];
  const copy = structuredClone(t),
    q = validateTripQuality(t);
  assert.deepEqual(t, copy);
  assert.ok(q.samples[0].qualityFlags.includes('invalid-coordinates'));
  assert.ok(q.samples[1].qualityFlags.includes('unavailable-speed'));
  assert.ok(q.intervals[1].reasons.includes('interruption'));
  assert.equal(q.coverage, 0);
});
test('missing speed excludes acceleration but leaves valid route coverage intact', () => {
  const t = trip([0, 10, 20]);
  t.samples[1].speed = null;
  const q = validateTripQuality(t);
  assert.equal(q.coverage, 1);
  assert.ok(q.intervals.every((i) => !i.accelerationEligible));
});
test('empty and zero-duration trips have unavailable coverage', () => {
  assert.equal(validateTripQuality(trip([])).coverage, 0);
  const t = trip([0]);
  t.endedAt = t.startedAt;
  assert.equal(validateTripQuality(t).coverage, null);
});
test('missing sequence and invalid timestamps mark gaps', () => {
  const t = trip([0, 5, 10]);
  t.samples[1].sequence = 3;
  t.samples[2].observedAt = 'bad';
  const q = validateTripQuality(t);
  assert.ok(q.intervals[0].reasons.includes('sequence-gap'));
  assert.ok(q.intervals[1].reasons.includes('invalid-interval'));
});
test('clock reversal does not double count overlapping coverage', () => {
  const q = validateTripQuality(trip([0, 10, 5, 15]));
  assert.equal(q.coveredSeconds, 15);
  assert.equal(q.coverage, 0.75);
});
test('a source invalid-time marker excludes a synthesized fallback timestamp', () => {
  const t = trip([0, 5]);
  t.samples[1].qualityFlags = ['invalid-time'];
  const q = validateTripQuality(t);
  assert.equal(q.intervals[0].accelerationEligible, false);
  assert.equal(q.coverage, 0);
});
test('timezone-less and impossible calendar timestamps are excluded', () => {
  const t = trip([0, 5, 10]);
  t.samples[1].observedAt = '2026-11-08T12:00:05';
  t.samples[2].observedAt = '2026-02-30T12:00:10Z';
  const q = validateTripQuality(t);
  assert.ok(q.intervals.every((i) => !i.accelerationEligible));
  assert.ok(q.samples[1].qualityFlags.includes('invalid-time'));
  assert.ok(q.samples[2].qualityFlags.includes('invalid-time'));
});
