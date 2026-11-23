import test from 'node:test';
import assert from 'node:assert/strict';
import { createPendingTripStore } from '../../src/lib/pending-trip-store.ts';

function storage() {
  const values = new Map();
  return {
    values,
    async getItem(key) {
      return values.get(key) ?? null;
    },
    async setItem(key, value) {
      values.set(key, value);
    },
    async removeItem(key) {
      values.delete(key);
    },
    async getAllKeys() {
      return [...values.keys()];
    },
  };
}
function trip(id = 'trip-one') {
  return {
    id,
    driverProfileId: 'profile-A',
    source: 'gps',
    status: 'saved',
    startedAt: '2026-11-06T12:00:00.000Z',
    endedAt: '2026-11-06T12:01:00.000Z',
    samples: [2, 0, 1].map((sequence) => ({
      sequence,
      observedAt: '2026-11-06T12:00:00.000Z',
      latitude: null,
      longitude: null,
      speed: sequence,
      speedUnit: 'm/s',
      source: 'gps',
      qualityFlags: [],
    })),
  };
}

test('failed save survives a new store instance and preserves the full draft', async () => {
  const disk = storage();
  const original = trip();
  const first = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  await assert.rejects(first.save('A', original));
  const received = [];
  const reopened = createPendingTripStore(disk, async (owner, value) =>
    received.push({ owner, value }),
  );
  assert.deepEqual(await reopened.list('A'), [original]);
  assert.deepEqual(await reopened.retry('A'), { saved: 1, failed: 0 });
  assert.deepEqual(received, [{ owner: 'A', value: original }]);
  assert.deepEqual(await reopened.list('A'), []);
});

test('a lost acknowledgement retries the original ID without a duplicate record', async () => {
  const disk = storage();
  const server = new Map();
  let first = true;
  const queue = createPendingTripStore(disk, async (_owner, value) => {
    server.set(value.id, structuredClone(value));
    if (first) {
      first = false;
      throw Error('connection lost after commit');
    }
  });
  await assert.rejects(queue.save('A', trip()));
  assert.deepEqual(await queue.retry('A'), { saved: 1, failed: 0 });
  assert.equal(server.size, 1);
  assert.deepEqual(
    [...server.values()][0].samples.map((s) => s.sequence),
    [2, 0, 1],
  );
});

test('account B cannot list or retry account A local drafts', async () => {
  const disk = storage();
  const queue = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  await assert.rejects(queue.save('A', trip()));
  assert.deepEqual(await queue.list('B'), []);
  assert.deepEqual(await queue.retry('B'), { saved: 0, failed: 0 });
  assert.equal((await queue.list('A')).length, 1);
});

test('continued retry failure retains the draft and reports failure', async () => {
  const disk = storage();
  const queue = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  await assert.rejects(queue.save('A', trip()));
  assert.deepEqual(await queue.retry('A'), { saved: 0, failed: 1 });
  assert.equal((await queue.list('A')).length, 1);
});

test('local storage failure prevents sending an unprotected draft', async () => {
  const disk = storage();
  disk.setItem = async () => {
    throw Error('disk full');
  };
  let calls = 0;
  const queue = createPendingTripStore(disk, async () => {
    calls++;
  });
  await assert.rejects(queue.save('A', trip()), /disk full/);
  assert.equal(calls, 0);
});

test('overlapping saves retain distinct original IDs', async () => {
  const disk = storage();
  const queue = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  await Promise.allSettled([queue.save('A', trip('one')), queue.save('A', trip('two'))]);
  assert.deepEqual((await queue.list('A')).map((t) => t.id).sort(), ['one', 'two']);
});

test('acknowledged saves remove only their own pending entry', async () => {
  const disk = storage();
  const queue = createPendingTripStore(disk, async (_owner, value) => {
    if (value.id === 'fail') throw Error('offline');
  });
  await assert.rejects(queue.save('A', trip('fail')));
  await queue.save('A', trip('ok'));
  assert.deepEqual(
    (await queue.list('A')).map((t) => t.id),
    ['fail'],
  );
});

test('draft values are snapshotted before queued asynchronous work', async () => {
  const disk = storage();
  const queue = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  const original = trip();
  const saving = queue.save('A', original);
  original.samples[0].speed = 999;
  await assert.rejects(saving);
  assert.equal((await queue.list('A'))[0].samples[0].speed, 2);
});

test('second draft persists while first upload is held open, including after reopening', async () => {
  const disk = storage();
  let releaseFirst;
  const gate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let firstUploadStarted;
  const firstStarted = new Promise((resolve) => {
    firstUploadStarted = resolve;
  });
  const queue = createPendingTripStore(disk, async (_owner, value) => {
    if (value.id === 'one') {
      firstUploadStarted();
      await gate;
    }
    throw Error('offline');
  });
  const first = queue.save('A', trip('one'));
  await firstStarted;
  const second = queue.save('A', trip('two'));
  await assert.rejects(second, /offline/);
  const reopened = createPendingTripStore(disk, async () => {
    throw Error('offline');
  });
  assert.deepEqual((await reopened.list('A')).map((t) => t.id).sort(), ['one', 'two']);
  releaseFirst();
  await assert.rejects(first, /offline/);
});

test('older upload acknowledgement cannot delete a newer draft of the same ID', async () => {
  const disk = storage();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let started;
  const startedPromise = new Promise((resolve) => {
    started = resolve;
  });
  const queue = createPendingTripStore(disk, async (_owner, value) => {
    if (value.samples[0].speed === 2) {
      started();
      await gate;
    }
    throw Error('offline');
  });
  const first = queue.save('A', trip('one'));
  await startedPromise;
  const changed = trip('one');
  changed.samples[0].speed = 99;
  const second = queue.save('A', changed);
  // Read must not be held hostage by the first network request.
  assert.equal((await queue.list('A'))[0].samples[0].speed, 99);
  release();
  await Promise.allSettled([first, second]);
  assert.equal((await queue.list('A'))[0].samples[0].speed, 99);
});

test('retry skips a stale snapshot after a newer version saves', async () => {
  const disk = storage();
  const server = new Map();
  let online = false;
  let releaseFirst;
  let firstStarted;
  const gate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const started = new Promise((resolve) => {
    firstStarted = resolve;
  });

  const queue = createPendingTripStore(disk, async (_owner, value) => {
    if (!online) throw Error('offline');
    if (value.id === 'one') {
      firstStarted();
      await gate;
    }
    server.set(value.id, structuredClone(value));
  });

  await assert.rejects(queue.save('A', trip('one')));
  await assert.rejects(queue.save('A', trip('two')));

  online = true;
  const retrying = queue.retry('A');
  await started;

  const newer = trip('two');
  newer.samples[0].speed = 99;
  await queue.save('A', newer);
  releaseFirst();

  assert.deepEqual(await retrying, { saved: 1, failed: 0 });
  assert.equal(server.get('two').samples[0].speed, 99);
  assert.deepEqual(await queue.list('A'), []);
});
