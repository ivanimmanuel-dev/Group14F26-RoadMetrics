import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { detectDrivingEvents } from '../src/lib/driving-analysis.ts';
import { validateTripQuality } from '../src/lib/trip-quality.ts';

// An optional argument selects a different CSV fixture module.
const fixtureUrl = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2]))
  : new URL('../src/fixtures/csv-test-trip.ts', import.meta.url);
let createCsvTestTrip;
try {
  ({ createCsvTestTrip } = await import(fixtureUrl.href));
} catch (error) {
  throw new Error('Could not load the CSV fixture. Check the module path.', { cause: error });
}
const trip = createCsvTestTrip({ id: 'csv-event-verification', driverProfileId: 'test-driver' });
const before = structuredClone(trip);
const quality = validateTripQuality(trip);
const events = detectDrivingEvents(quality);
assert.equal(trip.samples.length, 622);
assert.deepEqual(
  events.map((e) => ({
    kind: e.kind,
    from: e.intervals[0].fromSequence,
    to: e.intervals.at(-1).toSequence,
    intervalCount: e.intervals.length,
    peak: e.peakValue,
    ruleVersion: e.ruleVersion,
  })),
  [
    {
      kind: 'speed-threshold',
      from: 175,
      to: 186,
      intervalCount: 11,
      peak: 83.7,
      ruleVersion: 'prototype-v1',
    },
  ],
);
assert.deepEqual(detectDrivingEvents(validateTripQuality(trip)), events);
assert.deepEqual(trip, before);
for (const event of events) {
  for (const evidence of event.intervals) {
    assert.ok(
      quality.intervals.some(
        (i) =>
          i.fromSequence === evidence.fromSequence &&
          i.toSequence === evidence.toSequence &&
          i.accelerationEligible,
      ),
    );
  }
}
console.log(
  JSON.stringify(
    {
      readings: trip.samples.length,
      events: events.map((e) => ({
        kind: e.kind,
        fromSequence: e.intervals[0].fromSequence,
        toSequence: e.intervals.at(-1).toSequence,
        intervalCount: e.intervals.length,
        peakValue: e.peakValue,
      })),
      sourceUnchanged: true,
      repeatable: true,
    },
    null,
    2,
  ),
);
