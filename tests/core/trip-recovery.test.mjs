import test from 'node:test';
import assert from 'node:assert/strict';
import { createTripRecorder } from '../../src/lib/trip-recorder.ts';
import { validateTripQuality } from '../../src/lib/trip-quality.ts';

const originalDriver = {
  id: 'recovery-driver',
  account_id: 'recovery-owner',
  display_name: 'Recovery driver',
};
function environment(disk = new Map(), overrides = {}) {
  let now = Date.parse('2026-11-18T12:00:00Z'),
    deliver;
  const saved = [],
    watched = [],
    generated = [];
  const deps = {
    profile: async () => originalDriver,
    permission: async () => true,
    watch: async (read) => {
      deliver = read;
      const watcher = {
        removed: false,
        remove() {
          this.removed = true;
        },
      };
      watched.push(watcher);
      return watcher;
    },
    storage: {
      getItem: async (key) => disk.get(key) ?? null,
      setItem: async (key, value) => {
        disk.set(key, value);
      },
      removeItem: async (key) => {
        disk.delete(key);
      },
    },
    save: async (trip, owner) => {
      saved.push({ trip, owner });
    },
    uuid: () => {
      generated.push('generated-trip');
      return 'generated-trip';
    },
    now: () => now,
    ...overrides,
  };
  const recorder = createTripRecorder(deps);
  return {
    disk,
    deps,
    recorder,
    saved,
    watched,
    generated,
    advance(ms) {
      now += ms;
    },
    reading(speed) {
      deliver({ timestamp: now, coords: { latitude: 43, longitude: -80, speed } });
    },
  };
}
async function checkpoint() {
  const first = environment();
  await first.recorder.initialize();
  await first.recorder.start();
  first.reading(0);
  first.advance(1000);
  first.reading(null);
  await first.recorder.flush();
  const retained = structuredClone(first.recorder.getSnapshot().trip);
  // Copy only acknowledged durable state. No dispose/background callback is
  // delivered to the recovered instance, modelling abrupt process termination.
  const disk = new Map(first.disk);
  first.recorder.dispose();
  await first.recorder.flush();
  return { disk, retained };
}

test('a recovered trip can End without resuming GPS and preserves its complete retained identity/data', async () => {
  const { disk, retained } = await checkpoint();
  const recovered = environment(disk);
  recovered.advance(60_000);
  await recovered.recorder.initialize();
  const state = recovered.recorder.getSnapshot();
  assert.equal(state.phase, 'interrupted');
  assert.match(state.message, /Recovered/);
  assert.equal(state.trip.id, retained.id);
  assert.equal(state.trip.driverProfileId, retained.driverProfileId);
  assert.equal(state.trip.startedAt, retained.startedAt);
  assert.deepEqual(state.trip.samples, retained.samples);
  assert.equal(state.trip.interruptions[0].startedAt, retained.samples.at(-1).observedAt);
  assert.equal(state.trip.interruptions[0].endedAt, null);
  assert.equal(recovered.watched.length, 0);
  assert.equal(recovered.generated.length, 0);
  const ended = await recovered.recorder.end();
  assert.equal(ended.id, retained.id);
  assert.deepEqual(ended.samples, validateTripQuality(retained).samples);
  assert.equal(ended.interruptions[0].endedAt, ended.endedAt);
  assert.equal(recovered.saved[0].owner, originalDriver.account_id);
  assert.equal(recovered.saved[0].trip.driverProfileId, originalDriver.id);
  assert.equal(recovered.watched.length, 0);
  assert.equal(disk.size, 0);
  recovered.recorder.dispose();
});

for (const driver of [
  { ...originalDriver, account_id: 'another-account' },
  { ...originalDriver, id: 'another-profile' },
])
  test(`recovery does not expose a checkpoint to ${driver.account_id}/${driver.id}`, async () => {
    const { disk } = await checkpoint();
    const before = [...disk];
    const other = environment(disk, { profile: async () => driver });
    await other.recorder.initialize();
    assert.equal(other.recorder.getSnapshot().phase, 'idle');
    assert.equal(other.recorder.getSnapshot().trip, null);
    assert.deepEqual([...disk], before);
    assert.equal(other.watched.length, 0);
    other.recorder.dispose();
  });

test('permission denial on recovered Resume preserves readings and allows a later checked Resume', async () => {
  const { disk, retained } = await checkpoint();
  const recovered = environment(disk, { permission: async () => false });
  recovered.advance(60_000);
  await recovered.recorder.initialize();
  await recovered.recorder.start();
  assert.equal(recovered.recorder.getSnapshot().phase, 'interrupted');
  assert.match(recovered.recorder.getSnapshot().message, /permission/);
  assert.deepEqual(recovered.recorder.getSnapshot().trip.samples, retained.samples);
  assert.equal(recovered.watched.length, 0);
  recovered.deps.permission = async () => true;
  await recovered.recorder.start();
  recovered.reading(2);
  const resumed = recovered.recorder.getSnapshot();
  assert.equal(resumed.phase, 'recording');
  assert.equal(resumed.trip.id, retained.id);
  assert.deepEqual(
    resumed.trip.samples.map((sample) => sample.sequence),
    [0, 1, 2],
  );
  assert.deepEqual(resumed.trip.samples.slice(0, 2), retained.samples);
  assert.equal(resumed.trip.interruptions[0].endedAt, resumed.trip.samples[2].observedAt);
  assert.equal(recovered.generated.length, 0);
  await recovered.recorder.end();
  recovered.recorder.dispose();
});

test('an account change before recovered End cannot upload the trip and returning owner can retry', async () => {
  const { disk, retained } = await checkpoint();
  const recovered = environment(disk);
  await recovered.recorder.initialize();
  recovered.deps.profile = async () => ({ ...originalDriver, account_id: 'another-account' });
  const failed = await recovered.recorder.end();
  assert.equal(failed.status, 'save-failed');
  assert.equal(recovered.saved.length, 0);
  assert.match(recovered.recorder.getSnapshot().message, /account that owns/);
  assert.deepEqual(failed.samples, validateTripQuality(retained).samples);
  assert.ok(disk.size > 0);
  recovered.deps.profile = async () => originalDriver;
  recovered.advance(30_000);
  const retried = await recovered.recorder.end();
  assert.equal(retried.id, retained.id);
  assert.equal(retried.endedAt, failed.endedAt);
  assert.deepEqual(retried.samples, failed.samples);
  assert.equal(recovered.saved.length, 1);
  assert.equal(recovered.saved[0].owner, originalDriver.account_id);
  assert.equal(disk.size, 0);
  recovered.recorder.dispose();
});
