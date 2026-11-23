import test from 'node:test';
import assert from 'node:assert/strict';
import { createPendingTripStore, DeletedTripError } from '../../src/lib/pending-trip-store.ts';
import {
  createTripRecorder,
  clearDeletedRecordingCheckpoint,
  isProfileRecording,
} from '../../src/lib/trip-recorder.ts';

function storage(disk = new Map()) {
  return {
    disk,
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => {
      disk.set(key, value);
    },
    removeItem: async (key) => {
      disk.delete(key);
    },
    getAllKeys: async () => [...disk.keys()],
  };
}
const trip = (id = 'trip', driverProfileId = 'driver') => ({
  id,
  driverProfileId,
  startedAt: '2026-11-18T12:00:00Z',
  endedAt: '2026-11-18T12:01:00Z',
  source: 'gps',
  status: 'saved',
  samples: [],
});
test('confirmed deletion clears only its pending draft and blocks stale saves after reopening', async () => {
  const disk = storage(),
    pending = createPendingTripStore(disk, async () => {
      throw Error('offline');
    });
  for (const value of [trip(), trip('other')]) await assert.rejects(pending.save('owner', value));
  await pending.markDeleted('owner', 'driver', 'trip');
  assert.deepEqual(
    (await pending.list('owner')).map((value) => value.id),
    ['other'],
  );
  const reopened = createPendingTripStore(disk, async () => {
    throw Error('must not send');
  });
  await assert.rejects(reopened.save('owner', trip()), DeletedTripError);
  assert.equal((await reopened.list('owner')).length, 1);
});
test('deletion marker is scoped by account and never removes a mismatched profile draft', async () => {
  const disk = storage(),
    pending = createPendingTripStore(disk, async () => {
      throw Error('offline');
    });
  await assert.rejects(pending.save('owner', trip('same-id', 'other-profile')));
  await assert.rejects(pending.save('other-account', trip('same-id')));
  await pending.markDeleted('owner', 'driver', 'same-id');
  assert.equal((await pending.list('owner'))[0].driverProfileId, 'other-profile');
  assert.equal((await pending.list('other-account')).length, 1);
});
test('an in-flight acknowledgement cannot remove another draft or requeue the deleted draft', async () => {
  const disk = storage();
  let acknowledge;
  const hold = new Promise((resolve) => {
    acknowledge = resolve;
  });
  let started;
  const sending = new Promise((resolve) => {
    started = resolve;
  });
  const pending = createPendingTripStore(disk, async () => {
    started();
    await hold;
  });
  const saving = pending.save('owner', trip());
  await sending;
  await pending.markDeleted('owner', 'driver', 'trip');
  acknowledge();
  await saving;
  assert.deepEqual(await pending.list('owner'), []);
  await assert.rejects(pending.save('owner', trip()), DeletedTripError);
});
test('failed local marker persistence retains the draft for a cleanup retry', async () => {
  const disk = storage(),
    pending = createPendingTripStore(disk, async () => {
      throw Error('offline');
    });
  await assert.rejects(pending.save('owner', trip()));
  const setItem = disk.setItem;
  disk.setItem = async () => {
    throw Error('disk full');
  };
  await assert.rejects(pending.markDeleted('owner', 'driver', 'trip'), /disk full/);
  assert.equal((await pending.list('owner')).length, 1);
  disk.setItem = setItem;
  await pending.markDeleted('owner', 'driver', 'trip');
  assert.deepEqual(await pending.list('owner'), []);
});
function recorder(disk) {
  return createTripRecorder({
    profile: async () => ({ id: 'driver', account_id: 'owner', display_name: 'Driver' }),
    permission: async () => true,
    watch: async () => ({ remove() {} }),
    storage: disk,
    save: async () => {
      throw Error('offline');
    },
    uuid: () => 'recording-trip',
    now: () => Date.parse('2026-11-18T12:00:00Z'),
  });
}
test('deleted completed checkpoint releases its lock after Home disposal', async () => {
  const disk = storage(),
    current = recorder(disk);
  await current.initialize();
  await current.start();
  await current.end();
  current.dispose();
  await current.flush();
  assert.equal(isProfileRecording('owner', 'driver'), true);
  await clearDeletedRecordingCheckpoint(disk, 'owner', 'driver', 'recording-trip');
  assert.equal(isProfileRecording('owner', 'driver'), false);
  assert.equal(await disk.getItem('roadmetrics:active:v1:owner:driver'), null);
});
test('deleting another trip or account never clears an active checkpoint or lock', async () => {
  const disk = storage(),
    current = recorder(disk);
  await current.initialize();
  await current.start();
  await current.flush();
  const before = [...disk.disk];
  for (const [owner, id] of [
    ['owner', 'other-trip'],
    ['another-account', 'recording-trip'],
    ['owner', 'recording-trip'],
  ]) {
    await clearDeletedRecordingCheckpoint(disk, owner, 'driver', id);
    assert.deepEqual([...disk.disk], before);
    assert.equal(isProfileRecording('owner', 'driver'), true);
  }
  await current.end();
  current.dispose();
  await current.flush();
  await clearDeletedRecordingCheckpoint(disk, 'owner', 'driver', 'recording-trip');
});

for (const fromServer of [true, false])
  test(`Home retry clears a deleted ended trip (${fromServer ? 'server rejection' : 'local marker'}) and permits a new recording`, async () => {
    const disk = storage();
    let fail = true,
      nextId = 0;
    const pending = createPendingTripStore(disk, async () => {
      if (fail) throw Error('offline');
      throw new DeletedTripError();
    });
    const current = createTripRecorder({
      profile: async () => ({ id: 'driver', account_id: 'owner', display_name: 'Driver' }),
      permission: async () => true,
      watch: async () => ({ remove() {} }),
      storage: disk,
      save: async (value, owner) => {
        try {
          await pending.save(owner, value);
        } catch (error) {
          if (error instanceof DeletedTripError) {
            await clearDeletedRecordingCheckpoint(disk, owner, value.driverProfileId, value.id);
            await pending.markDeleted(owner, value.driverProfileId, value.id);
          }
          throw error;
        }
      },
      uuid: () => 'home-' + ++nextId,
      now: () => Date.parse('2026-11-19T12:00:00Z'),
    });
    await current.initialize();
    await current.start();
    await current.end();
    assert.equal(current.getSnapshot().phase, 'save-failed');
    if (!fromServer) await pending.markDeleted('owner', 'driver', 'home-1');
    fail = false;
    await current.end();
    await current.flush();
    assert.equal(current.getSnapshot().phase, 'idle');
    assert.equal(current.getSnapshot().trip, null);
    assert.match(current.getSnapshot().message, /trip was deleted/);
    assert.equal(await disk.getItem('roadmetrics:active:v1:owner:driver'), null);
    assert.equal(isProfileRecording('owner', 'driver'), false);
    assert.deepEqual(await pending.list('owner'), []);
    await current.start();
    assert.equal(current.getSnapshot().phase, 'recording');
    assert.equal(current.getSnapshot().trip.id, 'home-2');
    await current.end();
    current.dispose();
    await current.flush();
  });

test('deleted Home retry does not rewrite a checkpoint when device cleanup fails', async () => {
  const disk = storage();
  let deleted = false;
  const current = createTripRecorder({
    profile: async () => ({
      id: 'cleanup-driver',
      account_id: 'cleanup-owner',
      display_name: 'Driver',
    }),
    permission: async () => true,
    watch: async () => ({ remove() {} }),
    storage: disk,
    save: async () => {
      if (deleted) throw new DeletedTripError();
      throw Error('offline');
    },
    uuid: () => 'cleanup-trip',
    now: () => Date.parse('2026-11-19T12:00:00Z'),
  });
  await current.initialize();
  await current.start();
  await current.end();
  deleted = true;
  const remove = disk.removeItem;
  disk.removeItem = async () => {
    throw Error('device unavailable');
  };
  let writes = 0;
  const set = disk.setItem;
  disk.setItem = async (...args) => {
    writes++;
    await set(...args);
  };
  await current.end();
  assert.equal(writes, 1); // Only the pre-save snapshot, never a failed catch rewrite.
  assert.match(current.getSnapshot().message, /Retry to finish device cleanup/);
  disk.removeItem = remove;
  await current.end();
  assert.equal(current.getSnapshot().phase, 'idle');
  assert.equal(await disk.getItem('roadmetrics:active:v1:cleanup-owner:cleanup-driver'), null);
  current.dispose();
});
