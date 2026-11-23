import test from 'node:test';
import assert from 'node:assert/strict';
import { createTripRecorder, clearSavedRecordingCheckpoint } from '../../src/lib/trip-recorder.ts';
import { createPendingTripStore } from '../../src/lib/pending-trip-store.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
function harness(overrides = {}, disk = new Map()) {
  let clock = Date.parse('2026-11-08T12:00:00Z'),
    watches = 0,
    removals = 0,
    read,
    fail;
  const saves = [];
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
  const deps = {
    profile: async () => ({ id: 'driver', account_id: 'owner', display_name: 'Driver' }),
    permission: async () => true,
    watch: async (r, e) => {
      watches++;
      read = r;
      fail = e;
      return {
        remove() {
          removals++;
        },
      };
    },
    storage,
    save: async (trip) => {
      saves.push(trip);
    },
    uuid: () => 'trip-id',
    now: () => clock,
    ...overrides,
  };
  const recorder = createTripRecorder(deps);
  return {
    recorder,
    deps,
    disk,
    saves,
    get watches() {
      return watches;
    },
    get removals() {
      return removals;
    },
    advance(ms) {
      clock += ms;
    },
    fail(message) {
      fail(message);
    },
    read(speed = 1) {
      read({ timestamp: clock, coords: { latitude: 43, longitude: -80, speed } });
    },
  };
}
test('Start is synchronously guarded while profile and permission are pending', async () => {
  const permission = deferred();
  const h = harness({ permission: () => permission.promise });
  await h.recorder.initialize();
  const first = h.recorder.start();
  await h.recorder.start();
  assert.equal(h.recorder.getSnapshot().phase, 'starting');
  permission.resolve(true);
  await first;
  assert.equal(h.watches, 1);
  await h.recorder.start();
  assert.equal(h.watches, 1);
  h.recorder.dispose();
});
test('denied permission stays inactive and retry can start', async () => {
  const h = harness({ permission: async () => false });
  await h.recorder.initialize();
  await h.recorder.start();
  assert.equal(h.recorder.getSnapshot().phase, 'idle');
  assert.equal(h.watches, 0);
  assert.match(h.recorder.getSnapshot().message, /permission/);
  h.deps.permission = async () => true;
  await h.recorder.start();
  assert.equal(h.watches, 1);
  h.recorder.dispose();
});
for (const method of ['permission', 'watch'])
  test(`${method} rejection is readable, inactive and retryable`, async () => {
    const h = harness({
      [method]: async () => {
        throw Error('GPS unavailable');
      },
    });
    await h.recorder.initialize();
    await h.recorder.start();
    assert.equal(h.recorder.getSnapshot().phase, 'idle');
    assert.match(h.recorder.getSnapshot().message, /GPS unavailable/);
    assert.equal(h.recorder.getSnapshot().trip, null);
    h.recorder.dispose();
  });
test('late watcher after leaving Home is removed and callbacks are ignored', async () => {
  const watcher = deferred();
  let read;
  let removed = 0;
  const h = harness({
    watch: (r) => {
      read = r;
      return watcher.promise;
    },
  });
  await h.recorder.initialize();
  const start = h.recorder.start();
  await tick();
  h.recorder.dispose();
  watcher.resolve({
    remove() {
      removed++;
    },
  });
  await start;
  read({ timestamp: 0, coords: { latitude: 1, longitude: 1, speed: 0 } });
  assert.equal(removed, 1);
  assert.equal(h.recorder.getSnapshot().trip, null);
});
test('normal End removes collection first, retains units, zero/missing speed and stable identity', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read(0);
  h.advance(1000);
  h.read(-1);
  const [a, b] = await Promise.all([h.recorder.end(), h.recorder.end()]);
  assert.equal(h.removals, 1);
  assert.equal(a.id, b.id);
  assert.equal(a.endedAt, b.endedAt);
  assert.equal(h.saves.length, 1);
  assert.deepEqual(
    a.samples.map((s) => s.speed),
    [0, null],
  );
  assert.equal(a.samples[1].speedUnit, 'm/s');
  h.read(8);
  assert.equal(h.recorder.getSnapshot().trip.samples.length, 2);
  assert.equal(h.disk.size, 0);
  await h.recorder.end();
  assert.equal(h.saves.length, 1);
});
test('empty recordings finalize with no invented measurements', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  const t = await h.recorder.end();
  assert.equal(t.samples.length, 0);
  assert.equal(t.id, 'trip-id');
  assert.equal(t.status, 'saved');
});
test('a first GPS callback before watcher startup resolves is retained', async () => {
  const h = harness({
    watch: async (read) => {
      read({
        timestamp: Date.parse('2026-11-08T12:00:00Z'),
        coords: { latitude: 43, longitude: -80, speed: 0 },
      });
      return { remove() {} };
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  const t = await h.recorder.end();
  assert.equal(t.samples.length, 1);
  assert.equal(t.samples[0].sequence, 0);
});
test('an out-of-range native timestamp is retained as flagged and cannot crash collection', async () => {
  const h = harness({
    watch: async (read) => {
      read({ timestamp: 1e20, coords: { latitude: 43, longitude: -80, speed: 0 } });
      return { remove() {} };
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  const t = await h.recorder.end();
  assert.ok(t.samples[0].qualityFlags.includes('invalid-time'));
  assert.equal(t.samples[0].speed, 0);
});
test('permission loss retains the buffer; resume and End keep the same session and marker', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  h.advance(1000);
  h.recorder.interrupt('Permission withdrawn');
  h.read(10);
  assert.equal(h.recorder.getSnapshot().phase, 'interrupted');
  assert.equal(h.recorder.getSnapshot().trip.samples.length, 1);
  h.advance(4000);
  await h.recorder.start();
  h.read(2);
  const t = await h.recorder.end();
  assert.equal(t.id, 'trip-id');
  assert.deepEqual(
    t.samples.map((s) => s.sequence),
    [0, 1],
  );
  assert.equal(t.interruptions.length, 1);
  assert.ok(t.interruptions[0].endedAt);
});
test('watcher error during startup cancels and removes a late subscription', async () => {
  let removed = 0;
  const h = harness({
    watch: async (_r, error) => {
      error('permission revoked');
      return {
        remove() {
          removed++;
        },
      };
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  assert.equal(removed, 1);
  assert.equal(h.recorder.getSnapshot().phase, 'idle');
});
test('old watcher errors cannot interrupt a resumed watcher', async () => {
  const callbacks = [];
  const h = harness({
    watch: async (_r, e) => {
      callbacks.push(e);
      return { remove() {} };
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  h.recorder.interrupt('background');
  await h.recorder.start();
  callbacks[0]('late error');
  assert.equal(h.recorder.getSnapshot().phase, 'recording');
  h.recorder.dispose();
});
test('process termination restores durable readings, same ID, next sequence and an unknown gap', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  await h.recorder.flush();
  const next = harness({}, h.disk);
  await next.recorder.initialize();
  const recovered = next.recorder.getSnapshot();
  assert.equal(recovered.phase, 'interrupted');
  assert.equal(recovered.trip.id, 'trip-id');
  assert.equal(recovered.trip.samples.length, 1);
  assert.equal(recovered.trip.interruptions[0].endedAt, null);
  next.advance(5000);
  await next.recorder.start();
  next.read();
  const t = await next.recorder.end();
  assert.deepEqual(
    t.samples.map((s) => s.sequence),
    [0, 1],
  );
});
test('dispose checkpoints before another Home restores, including queued disk writes', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  h.recorder.dispose();
  const next = harness({}, h.disk);
  await next.recorder.initialize();
  assert.equal(next.recorder.getSnapshot().trip.samples.length, 1);
  assert.equal(next.recorder.getSnapshot().phase, 'interrupted');
  next.recorder.dispose();
  await next.recorder.flush();
});
test('account/profile checks reject starting or ending another owner session', async () => {
  const h = harness();
  await h.recorder.initialize();
  h.deps.profile = async () => ({ id: 'other', account_id: 'other', display_name: 'Other' });
  await h.recorder.start();
  assert.equal(h.watches, 0);
  assert.equal(h.recorder.getSnapshot().trip, null);
});
test('finalization binds the pending save to the recording owner', async () => {
  let owner;
  const h = harness({
    save: async (_trip, expectedOwner) => {
      owner = expectedOwner;
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  await h.recorder.end();
  assert.equal(owner, 'owner');
});
test('failed save survives reopening and retry reuses original end time and readings', async () => {
  const h = harness({
    save: async () => {
      throw Error('offline');
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  const failed = await h.recorder.end();
  assert.equal(failed.status, 'save-failed');
  const next = harness({}, h.disk);
  await next.recorder.initialize();
  next.advance(10000);
  const saved = await next.recorder.end();
  assert.equal(saved.endedAt, failed.endedAt);
  assert.equal(saved.id, failed.id);
  assert.deepEqual(saved.samples, failed.samples);
  assert.equal(next.saves.length, 1);
  assert.equal(next.disk.size, 0);
});
test('checkpoint failure interrupts collection and preserves memory for a later save', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  const set = h.deps.storage.setItem;
  h.deps.storage.setItem = async () => {
    throw Error('disk full');
  };
  h.read();
  await tick();
  assert.equal(h.recorder.getSnapshot().phase, 'interrupted');
  assert.equal(h.recorder.getSnapshot().trip.samples.length, 1);
  h.deps.storage.setItem = set;
  const t = await h.recorder.end();
  assert.equal(t.samples.length, 1);
});
test('real pending service retry after simulated partial upload stores one trip and one set of readings', async () => {
  const disk = new Map(),
    rows = new Map();
  let offline = true;
  const h = harness({}, disk);
  const pending = createPendingTripStore(h.deps.storage, async (_owner, t) => {
    // Simulate a transport failure after the remote server has accepted the write.
    rows.set(t.id, structuredClone(t));
    if (offline) throw Error('upload acknowledgement lost');
  });
  h.deps.save = (t) => pending.save('owner', t);
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  h.advance(1000);
  h.read();
  await h.recorder.end();
  const reopened = createPendingTripStore(h.deps.storage, async (_owner, t) => {
    rows.set(t.id, structuredClone(t));
  });
  assert.equal((await reopened.list('owner'))[0].samples.length, 2);
  offline = false;
  assert.deepEqual(await reopened.retry('owner'), { saved: 1, failed: 0 });
  await h.recorder.end();
  assert.equal(rows.size, 1);
  assert.equal(rows.get('trip-id').samples.length, 2);
  assert.deepEqual(await reopened.list('owner'), []);
});

test('pending retry clears the matching failed checkpoint and enables another trip', async () => {
  const h = harness(),
    rows = new Map();
  let online = false;
  const pending = createPendingTripStore(h.deps.storage, async (_owner, trip) => {
    if (!online) throw Error('offline');
    rows.set(trip.id, structuredClone(trip));
  });
  h.deps.save = (trip, owner) => pending.save(owner, trip);
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  h.advance(1000);
  const failed = await h.recorder.end();
  assert.equal(h.recorder.getSnapshot().phase, 'save-failed');
  online = true;
  const before = await pending.list('owner');
  assert.deepEqual(await pending.retry('owner'), { saved: 1, failed: 0 });
  await h.recorder.confirmSaved(before.map((trip) => trip.id));
  assert.equal(h.recorder.getSnapshot().phase, 'saved');
  assert.equal(h.recorder.getSnapshot().trip.endedAt, failed.endedAt);
  assert.equal(rows.size, 1);
  assert.equal(rows.get(failed.id).samples.length, 1);
  assert.equal(h.disk.size, 0);
  const reopened = harness({}, h.disk);
  await reopened.recorder.initialize();
  assert.equal(reopened.recorder.getSnapshot().phase, 'idle');
  await h.recorder.start();
  assert.equal(h.recorder.getSnapshot().phase, 'recording');
  h.recorder.dispose();
  await h.recorder.flush();
});
test('acknowledging another saved trip leaves the failed draft recoverable', async () => {
  const h = harness({
    save: async () => {
      throw Error('offline');
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  await h.recorder.end();
  const checkpoint = [...h.disk.entries()];
  await h.recorder.confirmSaved(['another-trip']);
  assert.equal(h.recorder.getSnapshot().phase, 'save-failed');
  assert.deepEqual([...h.disk.entries()], checkpoint);
});
test('a retry acknowledgement cannot clear an active recording', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  await h.recorder.flush();
  await h.recorder.confirmSaved(['trip-id']);
  assert.equal(h.recorder.getSnapshot().phase, 'recording');
  assert.equal(h.recorder.getSnapshot().trip.samples.length, 1);
  assert.equal(h.removals, 0);
  h.recorder.dispose();
  await h.recorder.flush();
});
test('an account switch cannot acknowledge the previous owners checkpoint', async () => {
  const h = harness({
    save: async () => {
      throw Error('offline');
    },
  });
  await h.recorder.initialize();
  await h.recorder.start();
  await h.recorder.end();
  h.deps.profile = async () => ({
    id: 'other-driver',
    account_id: 'other-owner',
    display_name: 'Other',
  });
  await h.recorder.confirmSaved(['trip-id']);
  assert.equal(h.recorder.getSnapshot().phase, 'save-failed');
  assert.equal(h.disk.size, 1);
});

test('retry from Trips clears the checkpoint before Home mounts again', async () => {
  const h = harness();
  let online = false;
  const pending = createPendingTripStore(h.deps.storage, async (owner, trip) => {
    if (!online) throw Error('offline');
    await clearSavedRecordingCheckpoint(h.deps.storage, owner, trip);
  });
  h.deps.save = (trip, owner) => pending.save(owner, trip);
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  await h.recorder.end();
  h.recorder.dispose();
  await h.recorder.flush();
  online = true;
  assert.deepEqual(await pending.retry('owner'), { saved: 1, failed: 0 });
  const reopened = harness({}, h.disk);
  await reopened.recorder.initialize();
  assert.equal(reopened.recorder.getSnapshot().phase, 'idle');
  assert.equal(h.disk.size, 0);
});
test('saving an older trip cannot erase another active checkpoint', async () => {
  const h = harness();
  await h.recorder.initialize();
  await h.recorder.start();
  h.read();
  await h.recorder.flush();
  await clearSavedRecordingCheckpoint(h.deps.storage, 'owner', {
    ...h.recorder.getSnapshot().trip,
    id: 'older-trip',
    endedAt: '2026-11-08T12:00:01Z',
  });
  assert.equal(h.disk.size, 1);
  h.recorder.dispose();
  await h.recorder.flush();
});
