import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalTripStore, SavedTripNotFoundError } from '../../src/lib/local-trip-store.ts';
import { loadTripWithStatistics } from '../../src/lib/trip-statistics.ts';
import { statisticsExampleTrip as example } from '../../src/fixtures/trips.ts';

function memoryStorage() {
  const records = new Map();
  return {
    records,
    async getItem(key) {
      return records.get(key) ?? null;
    },
    async setItem(key, value) {
      records.set(key, value);
    },
    async getAllKeys() {
      return [...records.keys()];
    },
  };
}

test('a new store instance retrieves the same saved trip and readings', async () => {
  const storage = memoryStorage();
  await createLocalTripStore(storage).saveTrip(example);
  const reopenedStore = createLocalTripStore(storage);
  assert.deepEqual(await reopenedStore.getTrip(example.driverProfileId, example.id), example);
});

test('saving the same trip replaces its record without creating duplicates', async () => {
  const storage = memoryStorage();
  const store = createLocalTripStore(storage);
  await store.saveTrip(example);
  const updated = { ...example, endedAt: '2026-11-04T12:02:00.000Z' };
  await store.saveTrip(updated);
  assert.equal(storage.records.size, 1);
  assert.deepEqual(await store.getTrip(example.driverProfileId, example.id), updated);
});

test('missing trips have a separate empty state', async () => {
  await assert.rejects(
    createLocalTripStore(memoryStorage()).getTrip(example.driverProfileId, example.id),
    SavedTripNotFoundError,
  );
});

test('a different profile cannot select the example record by its key', async () => {
  const store = createLocalTripStore(memoryStorage());
  await store.saveTrip(example);
  await assert.rejects(store.getTrip('another-profile', example.id), SavedTripNotFoundError);
});

for (const raw of ['broken json', '{}', JSON.stringify({ ...example, samples: [{}] })]) {
  test(`rejects damaged stored data: ${raw.slice(0, 24)}`, async () => {
    const store = createLocalTripStore({
      async getItem() {
        return raw;
      },
      async setItem() {},
    });
    await assert.rejects(store.getTrip(example.driverProfileId, example.id), /saved trip/i);
  });
}

test('a stored record with another trip ID is rejected', async () => {
  const storage = memoryStorage();
  const store = createLocalTripStore(storage);
  await store.saveTrip(example);
  const key = [...storage.records.keys()][0];
  storage.records.set(key, JSON.stringify({ ...example, id: 'another-trip' }));
  await assert.rejects(store.getTrip(example.driverProfileId, example.id), /invalid/);
});

test('write failures are returned to the caller', async () => {
  const failure = new Error('Storage is full.');
  const store = createLocalTripStore({
    async getItem() {
      return null;
    },
    async setItem() {
      throw failure;
    },
  });
  await assert.rejects(store.saveTrip(example), (error) => error === failure);
});

test('read failures are returned to the caller without example fallback', async () => {
  const failure = new Error('Storage is unavailable.');
  const store = createLocalTripStore({
    async getItem() {
      throw failure;
    },
    async setItem() {},
  });
  await assert.rejects(
    store.getTrip(example.driverProfileId, example.id),
    (error) => error === failure,
  );
});

test('the saved record flows through the shared statistics loader', async () => {
  const store = createLocalTripStore(memoryStorage());
  await store.saveTrip(example);
  const result = await loadTripWithStatistics(store.getTrip, example.driverProfileId, example.id);
  assert.deepEqual(result.trip, example);
  assert.deepEqual(result.statistics, { durationSeconds: 60, maximumSpeedKmh: 72 });
});

test('malformed trips are rejected before writing', async () => {
  const storage = memoryStorage();
  await assert.rejects(
    createLocalTripStore(storage).saveTrip({ ...example, samples: [{}] }),
    /invalid/,
  );
  assert.equal(storage.records.size, 0);
});

test('stored trips preserve missing and zero measurements', async () => {
  const store = createLocalTripStore(memoryStorage());
  const trip = {
    ...example,
    samples: [
      { ...example.samples[0], speed: 0 },
      { ...example.samples[1], speed: null },
    ],
  };
  await store.saveTrip(trip);
  assert.deepEqual(await store.getTrip(example.driverProfileId, example.id), trip);
});

test("lists only the selected profile's trips, each once", async () => {
  const store = createLocalTripStore(memoryStorage());
  const second = { ...example, id: 'second-trip' };
  const other = { ...example, id: 'other-trip', driverProfileId: 'another-profile' };
  await store.saveTrip(example);
  await store.saveTrip(example);
  await store.saveTrip(second);
  await store.saveTrip(other);
  const trips = await store.listTrips(example.driverProfileId);
  assert.deepEqual(trips.map((trip) => trip.id).sort(), [example.id, 'second-trip'].sort());
  assert.deepEqual(await store.listTrips('empty-profile'), []);
});

test('listing skips damaged records but reports storage failures', async () => {
  const storage = memoryStorage();
  const store = createLocalTripStore(storage);
  await store.saveTrip(example);
  storage.records.set([...storage.records.keys()][0] + 'x', 'broken json');
  assert.deepEqual(
    (await store.listTrips(example.driverProfileId)).map((trip) => trip.id),
    [example.id],
  );

  const failure = new Error('Storage is unavailable.');
  const failing = createLocalTripStore({
    async getItem() {
      return null;
    },
    async setItem() {},
    async getAllKeys() {
      throw failure;
    },
  });
  await assert.rejects(failing.listTrips(example.driverProfileId), (error) => error === failure);
});
