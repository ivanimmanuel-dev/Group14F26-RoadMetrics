import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSavedTripAnalysisQueue,
  startSavedTripAnalysis,
} from '../../src/storage/saved-trip-analysis.ts';

const trip = {
  id: 'trip',
  driverProfileId: 'driver',
  source: 'gps',
  status: 'saved',
  startedAt: '2026-11-11T12:00:00Z',
  endedAt: '2026-11-11T12:00:03Z',
  samples: [],
};

test('saved-trip analysis is pending until the store confirms replacement', async () => {
  let finishSave, beginSave;
  const saving = new Promise((resolve) => {
    beginSave = resolve;
  });
  const run = startSavedTripAnalysis(
    {
      async getTrip(profileId, tripId) {
        assert.deepEqual([profileId, tripId], ['driver', 'trip']);
        return trip;
      },
      async replaceAnalysis(analysis) {
        assert.equal(analysis.status, 'insufficient-data');
        assert.equal(analysis.tripId, 'trip');
        beginSave();
        await new Promise((resolve) => {
          finishSave = resolve;
        });
      },
    },
    'driver',
    'trip',
  );
  assert.equal(run.status, 'pending');
  await saving;
  finishSave();
  const result = await run.completion;
  assert.equal(result.status, 'insufficient-data');
  assert.equal(result.score, null);
});

test('failure leaves the saved trip intact and retry replaces the same trip result', async () => {
  const original = structuredClone(trip);
  const stored = new Map([['trip', { status: 'previous-result' }]]);
  let failing = true;
  const store = {
    async getTrip() {
      return trip;
    },
    async replaceAnalysis(analysis) {
      if (failing) throw new Error('Save unavailable');
      stored.set(analysis.tripId, analysis);
    },
  };
  const failed = await startSavedTripAnalysis(store, 'driver', 'trip').completion;
  assert.deepEqual(failed, { status: 'failed', tripId: 'trip', message: 'Save unavailable' });
  assert.deepEqual(stored.get('trip'), { status: 'previous-result' });
  assert.deepEqual(trip, original);
  failing = false;
  const retry = await startSavedTripAnalysis(store, 'driver', 'trip').completion;
  assert.equal(stored.size, 1);
  assert.deepEqual(stored.get('trip'), retry);
});

test('a different profile or unsaved trip cannot reach replacement', async () => {
  for (const input of [
    { ...trip, driverProfileId: 'other' },
    { ...trip, status: 'saving' },
  ]) {
    let saves = 0;
    const result = await startSavedTripAnalysis(
      {
        async getTrip() {
          return input;
        },
        async replaceAnalysis() {
          saves++;
        },
      },
      'driver',
      'trip',
    ).completion;
    assert.equal(result.status, 'failed');
    assert.equal(saves, 0);
  }
});

test('a failed queued attempt does not block a newer save for the same trip', async () => {
  let rejectFirst, startFirst;
  const firstStarted = new Promise((resolve) => {
    startFirst = resolve;
  });
  const stored = new Map();
  let writes = 0;
  const queue = createSavedTripAnalysisQueue({
    async getTrip() {
      return trip;
    },
    async replaceAnalysis(analysis) {
      writes++;
      if (writes === 1) {
        startFirst();
        await new Promise((_, reject) => {
          rejectFirst = reject;
        });
      }
      stored.set(analysis.tripId, analysis);
    },
  });

  const first = queue.enqueue('driver', 'trip');
  await firstStarted;
  const second = queue.enqueue('driver', 'trip');
  assert.equal(queue.getPending('driver', 'trip'), second);
  assert.equal(queue.getPending('other-driver', 'trip'), undefined);
  assert.equal(writes, 1);

  rejectFirst(new Error('Save unavailable'));
  assert.equal((await first).status, 'failed');
  const result = await second;
  assert.equal(result.status, 'insufficient-data');
  assert.equal(stored.size, 1);
  assert.deepEqual(stored.get('trip'), result);
  assert.equal(queue.getPending('driver', 'trip'), undefined);
});
