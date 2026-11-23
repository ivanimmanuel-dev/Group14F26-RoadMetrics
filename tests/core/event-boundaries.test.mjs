import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDrivingEvents, PROTOTYPE_ANALYSIS_POLICY } from '../../src/lib/driving-analysis.ts';
import { validateTripQuality } from '../../src/lib/trip-quality.ts';

const start = Date.parse('2026-11-15T12:00:00Z');
const at = (seconds) => new Date(start + seconds * 1000).toISOString();
function trip(speeds, times = speeds.map((_, i) => i), unit = 'm/s') {
  return {
    id: 'boundary-test',
    driverProfileId: 'driver',
    source: 'gps',
    status: 'saved',
    startedAt: at(0),
    endedAt: at(times.at(-1)),
    interruptions: [],
    samples: speeds.map((speed, sequence) => ({
      sequence,
      observedAt: at(times[sequence]),
      latitude: 43,
      longitude: -80,
      speed,
      speedUnit: unit,
      source: 'gps',
      qualityFlags: [],
    })),
  };
}
const events = (input) => detectDrivingEvents(validateTripQuality(input));
const kinds = (input) => events(input).map((e) => e.kind);

for (const unit of ['m/s', 'km/h']) {
  const factor = unit === 'km/h' ? 3.6 : 1;
  for (const [delta, qualifies] of [
    [2.999, false],
    [3, true],
    [3.001, true],
  ]) {
    test(`${unit}: acceleration ${delta} m/s² has the expected inclusive boundary`, () => {
      const input = trip(
        [0, delta, delta * 2].map((v) => v * factor),
        undefined,
        unit,
      );
      assert.deepEqual(kinds(input), qualifies ? ['acceleration'] : []);
    });
    test(`${unit}: braking -${delta} m/s² has the expected inclusive boundary`, () => {
      const input = trip(
        [20, 20 - delta, 20 - delta * 2].map((v) => v * factor),
        undefined,
        unit,
      );
      assert.deepEqual(kinds(input), qualifies ? ['braking'] : []);
    });
  }
  for (const [kmh, qualifies] of [
    [79.999, false],
    [80, false],
    [80.001, true],
  ]) {
    test(`${unit}: constant ${kmh} km/h has the expected strict speed boundary`, () => {
      const speed = unit === 'km/h' ? kmh : kmh / 3.6;
      assert.deepEqual(
        kinds(trip([speed, speed, speed], undefined, unit)),
        qualifies ? ['speed-threshold'] : [],
      );
    });
  }
}

test('each speed interval needs both endpoints above the threshold', () => {
  assert.deepEqual(kinds(trip([80, 81, 82], undefined, 'km/h')), []);
  assert.deepEqual(kinds(trip([82, 81, 80], undefined, 'km/h')), []);
});
test('long qualifying runs are one episode; a normal interval separates two episodes', () => {
  const long = events(trip([0, 3, 6, 9, 12]));
  assert.equal(long.length, 1);
  assert.equal(long[0].intervals.length, 4);
  assert.deepEqual([long[0].startedAt, long[0].endedAt], [at(0), at(4)]);
  const split = events(trip([0, 3, 6, 6, 9, 12]));
  assert.deepEqual(
    split.map((e) => e.intervals.map((i) => i.toSequence)),
    [
      [1, 2],
      [4, 5],
    ],
  );
});
test('acceleration and braking at the end of a trip are flushed separately', () => {
  const result = events(trip([0, 3, 6, 3, 0]));
  assert.deepEqual(
    result.map((e) => e.kind),
    ['acceleration', 'braking'],
  );
  assert.deepEqual(
    result.map((e) => [e.startedAt, e.endedAt]),
    [
      [at(0), at(2)],
      [at(2), at(4)],
    ],
  );
});
test('elapsed time, rather than sample count, determines acceleration', () => {
  assert.deepEqual(kinds(trip([0, 6, 12], [0, 2, 4])), ['acceleration']);
  assert.deepEqual(kinds(trip([0, 6, 12], [0, 3, 6])), []);
});
test('exactly ten seconds remains eligible; a longer interval splits speed episodes', () => {
  const speeds = [90, 90, 90, 90, 90, 90];
  assert.equal(events(trip(speeds, [0, 1, 2, 12, 13, 14], 'km/h')).length, 1);
  const result = events(trip(speeds, [0, 1, 2, 12.001, 13.001, 14.001], 'km/h'));
  assert.deepEqual(
    result.map((e) => e.intervals.map((i) => i.toSequence)),
    [
      [1, 2],
      [4, 5],
    ],
  );
});
for (const [name, alter] of [
  [
    'missing speed',
    (t) => {
      t.samples[3].speed = null;
    },
  ],
  [
    'negative speed',
    (t) => {
      t.samples[3].speed = -1;
    },
  ],
  [
    'invalid coordinates',
    (t) => {
      t.samples[3].latitude = 91;
    },
  ],
  [
    'invalid timestamp',
    (t) => {
      t.samples[3].observedAt = 'invalid';
    },
  ],
  [
    'sequence gap',
    (t) => {
      t.samples.slice(3).forEach((s) => {
        s.sequence += 1;
      });
    },
  ],
  [
    'duplicate timestamp',
    (t) => {
      t.samples[3].observedAt = t.samples[2].observedAt;
    },
  ],
  [
    'reversed timestamp',
    (t) => {
      t.samples[3].observedAt = at(1.5);
    },
  ],
  [
    'recording interruption',
    (t) => {
      t.interruptions = [{ startedAt: at(2.2), endedAt: at(2.8), reason: 'background' }];
    },
  ],
]) {
  test(`${name} prevents bridging separate speed episodes`, () => {
    const input = trip(Array(7).fill(90), undefined, 'km/h');
    alter(input);
    const before = structuredClone(input),
      result = events(input);
    assert.equal(result.length, 2);
    assert.ok(result[0].intervals.every((i) => i.toSequence <= 2));
    assert.ok(result[1].intervals.every((i) => i.fromSequence >= input.samples[3].sequence));
    assert.deepEqual(input, before);
  });
}
test('overlapping event kinds retain deterministic order and their own evidence', () => {
  const input = trip([25, 28, 31]);
  const result = events(input);
  assert.deepEqual(
    result.map((e) => e.kind),
    ['acceleration', 'speed-threshold'],
  );
  for (const event of result) {
    assert.equal(event.ruleVersion, PROTOTYPE_ANALYSIS_POLICY.version);
    assert.deepEqual(
      event.intervals.map((i) => [i.fromSequence, i.toSequence]),
      [
        [0, 1],
        [1, 2],
      ],
    );
  }
  assert.deepEqual(events(input), result);
});
