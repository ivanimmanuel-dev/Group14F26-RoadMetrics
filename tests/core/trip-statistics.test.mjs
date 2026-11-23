import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTripStatistics, loadTripWithStatistics } from '../../src/lib/trip-statistics.ts';
import { statisticsExampleTrip } from '../../src/fixtures/trips.ts';

const trip = (changes = {}) => ({ ...statisticsExampleTrip, ...changes });
const sample = (speed, speedUnit = 'm/s') => ({
  ...statisticsExampleTrip.samples[0],
  speed,
  speedUnit,
});

test('required example: 60 seconds and 72 km/h', () => {
  assert.deepEqual(calculateTripStatistics(statisticsExampleTrip), {
    durationSeconds: 60,
    maximumSpeedKmh: 72,
  });
});

test('mixed declared units are normalized before selecting the maximum', () => {
  assert.equal(
    calculateTripStatistics(trip({ samples: [sample(25), sample(100, 'km/h')] })).maximumSpeedKmh,
    100,
  );
});

test('missing, negative, non-finite, unknown-unit and overflowing speeds are ignored', () => {
  const samples = [
    sample(null),
    sample(-1),
    sample(NaN),
    sample(Infinity),
    sample(-Infinity),
    sample(100, 'knots'),
    sample(Number.MAX_VALUE),
    sample(10),
  ];
  assert.equal(calculateTripStatistics(trip({ samples })).maximumSpeedKmh, 36);
});

for (const samples of [[], [sample(null)], [sample(-1), sample(NaN)]]) {
  test(`no usable speed is unavailable: ${JSON.stringify(samples.map((s) => s.speed))}`, () => {
    assert.equal(calculateTripStatistics(trip({ samples })).maximumSpeedKmh, null);
  });
}

test('zero speed is available, including alongside missing readings', () => {
  assert.equal(
    calculateTripStatistics(trip({ samples: [sample(null), sample(0)] })).maximumSpeedKmh,
    0,
  );
});

for (const changes of [
  { startedAt: null },
  { endedAt: null },
  { startedAt: '' },
  { startedAt: 'invalid' },
  { endedAt: '2026-11-04T11:59:59Z' },
  { startedAt: '2026-02-30T12:00:00Z' },
  { startedAt: '2026-02-29T12:00:00Z' },
  { startedAt: '2026-11-04T24:00:00Z' },
  { startedAt: '2026-11-04T12:00:00' },
  { startedAt: '2026-13-04T12:00:00Z' },
  { startedAt: '2026-11-04T12:60:00Z' },
  { startedAt: '2026-11-04T12:00:00+24:00' },
]) {
  test(`invalid or missing timing is unavailable: ${JSON.stringify(changes)}`, () => {
    assert.equal(calculateTripStatistics(trip(changes)).durationSeconds, null);
  });
}

test('zero-length trip remains a valid duration', () => {
  assert.equal(
    calculateTripStatistics(trip({ endedAt: statisticsExampleTrip.startedAt })).durationSeconds,
    0,
  );
});

test('timezone offsets and fractional seconds are respected', () => {
  const result = calculateTripStatistics(
    trip({ startedAt: '2026-11-04T14:00:00.250+02:00', endedAt: '2026-11-04T12:01:00.750Z' }),
  );
  assert.equal(result.durationSeconds, 60.5);
});

test('valid leap-day timing is accepted', () => {
  assert.equal(
    calculateTripStatistics(
      trip({ startedAt: '2028-02-29T12:00:00Z', endedAt: '2028-02-29T12:01:00Z' }),
    ).durationSeconds,
    60,
  );
});

test('invalid timing does not discard usable speed measurements', () => {
  assert.deepEqual(calculateTripStatistics(trip({ startedAt: null })), {
    durationSeconds: null,
    maximumSpeedKmh: 72,
  });
});

test('calculations do not mutate input and are deterministic', () => {
  const samples = Object.freeze(
    statisticsExampleTrip.samples.map((s) =>
      Object.freeze({ ...s, qualityFlags: Object.freeze([...s.qualityFlags]) }),
    ),
  );
  const input = Object.freeze(trip({ samples }));
  const before = JSON.stringify(input);
  assert.deepEqual(calculateTripStatistics(input), calculateTripStatistics(input));
  assert.equal(JSON.stringify(input), before);
});

test('one thousand readings are processed without changing their order', () => {
  const samples = Array.from({ length: 1000 }, (_, sequence) => ({
    ...sample(sequence / 10, 'km/h'),
    sequence,
  }));
  assert.deepEqual(calculateTripStatistics(trip({ samples })), {
    durationSeconds: 60,
    maximumSpeedKmh: 99.9,
  });
  assert.deepEqual(
    samples.map((s) => s.sequence),
    Array.from({ length: 1000 }, (_, i) => i),
  );
});

test('database timestamps with microsecond precision are accepted', () => {
  const result = calculateTripStatistics(
    trip({
      startedAt: '2026-11-04T12:00:00.250000+00:00',
      endedAt: '2026-11-04T12:01:00.750000+00:00',
    }),
  );
  assert.equal(result.durationSeconds, 60.5);
});

test('loads the selected trip and returns its calculated statistics', async () => {
  const calls = [];
  const getTrip = async (driverProfileId, tripId) => {
    calls.push({ driverProfileId, tripId });
    return statisticsExampleTrip;
  };
  const result = await loadTripWithStatistics(
    getTrip,
    statisticsExampleTrip.driverProfileId,
    statisticsExampleTrip.id,
  );

  assert.deepEqual(calls, [
    {
      driverProfileId: statisticsExampleTrip.driverProfileId,
      tripId: statisticsExampleTrip.id,
    },
  ]);
  assert.equal(result.trip, statisticsExampleTrip);
  assert.deepEqual(result.statistics, { durationSeconds: 60, maximumSpeedKmh: 72 });
});

test('retrieval failures are propagated without returning example data', async () => {
  const failure = new Error('Trip retrieval failed.');
  const getTrip = async () => {
    throw failure;
  };
  await assert.rejects(
    loadTripWithStatistics(
      getTrip,
      statisticsExampleTrip.driverProfileId,
      statisticsExampleTrip.id,
    ),
    (error) => error === failure,
  );
});

for (const changes of [{ id: 'another-trip' }, { driverProfileId: 'another-profile' }]) {
  test(`rejects a mismatched retrieved trip: ${JSON.stringify(changes)}`, async () => {
    await assert.rejects(
      loadTripWithStatistics(
        async () => trip(changes),
        statisticsExampleTrip.driverProfileId,
        statisticsExampleTrip.id,
      ),
      /does not match the selected trip/,
    );
  });
}

test('retrieved trips without readings keep maximum speed unavailable', async () => {
  const result = await loadTripWithStatistics(
    async () => trip({ samples: [] }),
    statisticsExampleTrip.driverProfileId,
    statisticsExampleTrip.id,
  );
  assert.deepEqual(result.statistics, { durationSeconds: 60, maximumSpeedKmh: null });
});

test('uses newly retrieved readings on each request', async () => {
  let speed = 10;
  const getTrip = async () => trip({ samples: [sample(speed)] });
  const first = await loadTripWithStatistics(
    getTrip,
    statisticsExampleTrip.driverProfileId,
    statisticsExampleTrip.id,
  );
  speed = 20;
  const second = await loadTripWithStatistics(
    getTrip,
    statisticsExampleTrip.driverProfileId,
    statisticsExampleTrip.id,
  );
  assert.equal(first.statistics.maximumSpeedKmh, 36);
  assert.equal(second.statistics.maximumSpeedKmh, 72);
});
