import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundTripStore, recordingKey } from '../../src/lib/background-trip-store.ts';
const start = Date.parse('2026-12-06T12:00:00Z');
const owner = { accountId: 'account-a', profileId: 'driver-a', tripId: 'trip-a' };
const trip = () => ({
  id: 'trip-a',
  driverProfileId: 'driver-a',
  startedAt: new Date(start).toISOString(),
  endedAt: null,
  source: 'gps',
  status: 'recording',
  samples: [],
  interruptions: [],
});
const point = (seconds, speed = 2) => ({
  timestamp: start + seconds * 1000,
  coords: { latitude: 43, longitude: -80, speed },
});
function harness() {
  const disk = new Map();
  let now = start + 5000;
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
  };
  return {
    disk,
    storage,
    store: createBackgroundTripStore(storage, () => now),
    time(v) {
      now = v;
    },
  };
}
test('background deliveries persist without any mounted UI and survive a new store instance', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.append([point(1), point(2)], owner);
  const recovered = await createBackgroundTripStore(h.storage).read(owner);
  assert.equal(recovered.samples.length, 2);
  assert.equal(recovered.startedAt, trip().startedAt);
});
test('concurrent batches serialize, sort each batch and deduplicate redelivery', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await Promise.all([
    h.store.append([point(2), point(1)], owner),
    h.store.append([point(2), point(3)], owner),
  ]);
  const saved = await h.store.read(owner);
  assert.deepEqual(
    saved.samples.map((s) => s.sequence),
    [0, 1, 2],
  );
  assert.deepEqual(
    saved.samples.map((s) => s.observedAt),
    [1, 2, 3].map((s) => new Date(start + s * 1000).toISOString()),
  );
});
test('ending closes delivery before a late batch and retries retain the first end time', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.append([point(1)], owner);
  const [ended] = await Promise.all([h.store.finish(owner), h.store.append([point(2)], owner)]);
  h.time(start + 100000);
  const retry = await h.store.finish(owner);
  assert.equal(retry.endedAt, ended.endedAt);
  assert.equal(retry.samples.length, 1);
  assert.equal(await h.store.active(), null);
});
test('another account cannot take over, finish or append to the current recording', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  const b = { accountId: 'b', profileId: 'b', tripId: 'b' };
  await assert.rejects(h.store.begin(b, { ...trip(), id: 'b', driverProfileId: 'b' }));
  await assert.rejects(h.store.finish(b));
  await h.store.append([point(1)], b);
  assert.equal((await h.store.read(owner)).samples.length, 0);
});
test('a delayed old-session batch cannot be attached to a new trip', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.finish(owner);
  const next = { ...owner, tripId: 'next' };
  await h.store.begin(next, {
    ...trip(),
    id: 'next',
    startedAt: new Date(start + 10000).toISOString(),
  });
  await h.store.append([point(11)], owner);
  await h.store.append([point(1)], next);
  assert.equal((await h.store.read(owner)).samples.length, 0);
});
test('pause preserves observations, stops collection and records an interruption', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.append([point(1)], owner);
  await h.store.pause('Permission withdrawn');
  await h.store.append([point(2)], owner);
  const saved = await h.store.read(owner);
  assert.equal(saved.samples.length, 1);
  assert.equal(saved.status, 'interrupted');
  assert.equal(saved.interruptions[0].reason, 'Permission withdrawn');
  assert.equal(await h.store.active(), null);
});
test('invalid measurements remain missing and invalid timestamps are flagged', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.append(
    [{ timestamp: NaN, coords: { latitude: NaN, longitude: -80, speed: -1 } }],
    owner,
  );
  const sample = (await h.store.read(owner)).samples[0];
  assert.equal(sample.latitude, null);
  assert.equal(sample.speed, null);
  assert.deepEqual(sample.qualityFlags, ['invalid-time']);
});
test('active checkpoint cannot be cleared as a completed trip', async () => {
  const h = harness();
  await h.store.begin(owner, trip());
  await h.store.clear(owner);
  assert.ok(h.disk.has(recordingKey(owner)));
  await h.store.finish(owner);
  await h.store.clear(owner);
  assert.equal(await h.store.read(owner), null);
});
