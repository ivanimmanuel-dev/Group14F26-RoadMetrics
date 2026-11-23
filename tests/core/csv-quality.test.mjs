import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCsvTestTrip } from '../../src/fixtures/csv-test-trip.ts';
import { createCsvTestTripLoader } from '../../src/lib/csv-test-trip-loader.ts';
import { validateTripQuality } from '../../src/lib/trip-quality.ts';
import { calculateTripStatistics } from '../../src/lib/trip-statistics.ts';
import { createLocalTripStore } from '../../src/lib/local-trip-store.ts';
import { createPendingTripStore } from '../../src/lib/pending-trip-store.ts';

const identity = { id: '00000000-0000-4000-8000-000000000079', driverProfileId: 'driver' };
const fixture = () => createCsvTestTrip(identity);
function verify(trip) {
  assert.equal(trip.samples.length, 622);
  assert.deepEqual(calculateTripStatistics(trip), { durationSeconds: 662, maximumSpeedKmh: 83.7 });
  const q = validateTripQuality(trip);
  assert.equal(q.intervals.length, 621);
  assert.deepEqual(
    q.gaps.map((i) => i.toSequence),
    [1, 265, 323, 326, 559, 569],
  );
  assert.ok(q.gaps.every((i) => i.seconds === 0 && i.reasons.join(',') === 'invalid-interval'));
  assert.equal(q.intervals.filter((i) => i.routeEligible).length, 615);
  assert.equal(q.intervals.filter((i) => i.accelerationEligible).length, 615);
  assert.equal(q.coveredSeconds, 662);
  assert.equal(q.coverage, 1);
  assert.ok(q.samples.every((s) => s.qualityFlags.length === 0));
}
test('synthetic CSV has the current quality-policy baseline without modifying raw readings', () => {
  const trip = fixture(),
    before = structuredClone(trip);
  verify(trip);
  verify(trip);
  assert.deepEqual(trip, before);
  assert.equal(trip.samples.filter((s) => s.speed === 0).length, 64);
});
test('every source row retains its coordinates, speed, source and Toronto wall clock', () => {
  const rows = readFileSync(
    new URL('../../src/fixtures/csv/Synthetic Test Trip.csv', import.meta.url),
    'utf8',
  )
    .trimEnd()
    .split('\r\n')
    .slice(1);
  const trip = fixture();
  assert.equal(rows.length, trip.samples.length);
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  rows.forEach((row, index) => {
    const match = /^"([^"]+)",([^,]+),([^,]+),([^,]+),([^,]+)$/.exec(row);
    assert.ok(match);
    const sample = trip.samples[index];
    assert.equal(sample.sequence, index);
    assert.equal(clock.format(new Date(sample.observedAt)).replace(/\u202f/g, ' '), match[1]);
    assert.equal(sample.latitude, Number(match[2]));
    assert.equal(sample.longitude, Number(match[3]));
    assert.equal(sample.speed, Number(match[4]));
    assert.equal(sample.speedUnit, 'km/h');
    assert.equal(sample.source, match[5]);
  });
});
test('loader, durable pending save, retry and fresh-store reopen preserve the full quality baseline', async () => {
  const disk = new Map(),
    database = new Map();
  const storage = {
    async getItem(k) {
      return disk.get(k) ?? null;
    },
    async setItem(k, v) {
      disk.set(k, v);
    },
    async removeItem(k) {
      disk.delete(k);
    },
    async getAllKeys() {
      return [...disk.keys()];
    },
  };
  const backend = {
    ...storage,
    async getItem(k) {
      return database.get(k) ?? null;
    },
    async setItem(k, v) {
      database.set(k, v);
    },
    async getAllKeys() {
      return [...database.keys()];
    },
  };
  let offline = true;
  const send = async (owner, trip) => {
    assert.equal(owner, 'owner');
    if (offline) throw Error('offline');
    await createLocalTripStore(backend).saveTrip(trip);
  };
  let pending = createPendingTripStore(storage, send);
  const loader = () =>
    createCsvTestTripLoader({
      storage,
      uuid: () => identity.id,
      profile: async () => ({ id: 'driver', accountId: 'owner' }),
      saveTrip: (trip, owner) => pending.save(owner, trip),
    });
  await assert.rejects(loader().load(), /offline/);
  assert.equal((await pending.list('owner')).length, 1);
  pending = createPendingTripStore(storage, send);
  offline = false;
  assert.deepEqual(await pending.retry('owner'), { saved: 1, failed: 0 });
  const reopened = await createLocalTripStore(backend).getTrip('driver', identity.id);
  verify(reopened);
  assert.deepEqual(reopened, fixture());
  assert.equal(reopened.isExample, true);
  await loader().load();
  assert.equal((await createLocalTripStore(backend).listTrips('driver')).length, 1);
});
test('missing and invalid measurements remain visible and exclude only affected eligibility', () => {
  const trip = fixture();
  trip.samples[10].speed = null;
  trip.samples[20].latitude = 91;
  trip.samples[30].speed = -1;
  const before = structuredClone(trip),
    q = validateTripQuality(trip);
  assert.ok(q.samples[10].qualityFlags.includes('unavailable-speed'));
  assert.ok(q.samples[20].qualityFlags.includes('invalid-coordinates'));
  assert.ok(q.samples[30].qualityFlags.includes('unavailable-speed'));
  assert.equal(q.intervals[9].routeEligible, true);
  assert.equal(q.intervals[9].accelerationEligible, false);
  assert.equal(q.intervals[19].routeEligible, false);
  assert.deepEqual(trip, before);
});
