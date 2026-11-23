import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysisAttemptReports } from '../../src/lib/analysis-attempts.ts';
import { startSavedTripAnalysis } from '../../src/storage/saved-trip-analysis.ts';
function setup() {
  const disk = new Map();
  const reportsOnDisk = () =>
    [...disk]
      .filter(([key]) => key.startsWith('roadmetrics:analysis-report:'))
      .map(([, raw]) => raw);
  let owner = 'owner',
    online = false,
    ids = 0;
  const sent = [];
  const storage = {
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => {
      disk.set(key, value);
    },
    removeItem: async (key) => {
      disk.delete(key);
    },
    getAllKeys: async () => [...disk.keys()],
  };
  const deps = {
    storage,
    currentOwner: async () => owner,
    uuid: () => 'attempt-' + ++ids,
    now: () => 1000,
    report: async (account, value) => {
      if (!online) throw Error('offline');
      sent.push([account, value]);
      return true;
    },
  };
  return {
    disk,
    reportsOnDisk,
    deps,
    sent,
    reports: createAnalysisAttemptReports(deps),
    online: () => {
      online = true;
    },
    owner: (value) => {
      owner = value;
    },
  };
}
const trip = {
  id: 'trip',
  driverProfileId: 'driver',
  source: 'gps',
  status: 'saved',
  startedAt: '2026-11-19T12:00:00Z',
  endedAt: '2026-11-19T12:00:03Z',
  samples: [],
};

test('offline failure persists a safe category, survives restart and replays only under its account', async () => {
  const s = setup(),
    attempt = await s.reports.begin('driver', 'trip');
  await attempt.finish('failed', 'connection');
  await s.reports.flush('owner');
  assert.equal(s.reportsOnDisk().length, 1);
  const raw = s.reportsOnDisk()[0];
  assert.equal(JSON.parse(raw).failureCategory, 'connection');
  assert.ok(!raw.includes('password'));
  const reopened = createAnalysisAttemptReports(s.deps);
  s.online();
  s.owner('other');
  await reopened.flush('owner');
  assert.equal(s.sent.length, 0);
  assert.equal(s.reportsOnDisk().length, 1);
  s.owner('owner');
  await reopened.flush('owner');
  assert.equal(s.sent.at(-1)[1].status, 'failed');
  assert.equal(s.reportsOnDisk().length, 0);
});

test('each retry has a distinct identity and monotonic device timestamp without duplicate report rows', async () => {
  const s = setup();
  const first = await s.reports.begin('driver', 'trip');
  await first.finish('failed', 'save-failed');
  const second = await s.reports.begin('driver', 'trip');
  await second.finish('complete');
  await s.reports.flush('owner');
  const attempts = s.reportsOnDisk().map((raw) => JSON.parse(raw));
  assert.equal(attempts.length, 2);
  assert.notEqual(attempts[0].id, attempts[1].id);
  assert.ok(attempts[1].startedAt > attempts[0].startedAt);
  s.online();
  await s.reports.flush('owner');
  await s.reports.flush('owner');
  assert.equal(s.sent.length, 2);
  assert.equal(s.sent[1][1].status, 'complete');
});

test('unavailable/deleted parent drops only that report and never retries the trip save', async () => {
  const s = setup();
  await s.reports.begin('driver', 'deleted');
  await s.reports.begin('driver', 'kept');
  await s.reports.flush('owner');
  const replay = createAnalysisAttemptReports({
    ...s.deps,
    report: async (_owner, attempt) => {
      if (attempt.tripId === 'deleted') return false;
      throw Error('offline');
    },
  });
  await replay.flush('owner');
  assert.equal(s.reportsOnDisk().length, 1);
  assert.equal(JSON.parse(s.reportsOnDisk()[0]).tripId, 'kept');
});

test('a slow report does not block analysis and a late pending acknowledgement cannot erase completion', async () => {
  const s = setup();
  let release, started;
  const sending = new Promise((resolve) => {
    started = resolve;
  });
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const reports = createAnalysisAttemptReports({
    ...s.deps,
    report: async () => {
      started();
      await wait;
      return true;
    },
  });
  const handle = await reports.begin('driver', 'trip');
  await sending;
  await handle.finish('complete');
  assert.equal(JSON.parse(s.reportsOnDisk()[0]).status, 'complete');
  release();
  await reports.flush('owner');
  assert.equal(s.reportsOnDisk().length, 0);
});

test('failed analysis replacement retains the existing result and records no raw error content', async () => {
  const s = setup();
  let stored = { score: 87 };
  const store = {
    beginAttempt: s.reports.begin,
    getTrip: async () => trip,
    replaceAnalysis: async () => {
      throw Error('save failure: password=secret location=private');
    },
  };
  const result = await startSavedTripAnalysis(store, 'driver', 'trip').completion;
  assert.equal(result.status, 'failed');
  assert.equal(stored.score, 87);
  await s.reports.flush('owner');
  const value = JSON.parse(s.reportsOnDisk()[0]);
  assert.equal(value.status, 'failed');
  assert.equal(value.failureCategory, 'save-failed');
  assert.ok(!JSON.stringify(value).includes('secret'));
  assert.ok(!JSON.stringify(value).includes('private'));
  store.replaceAnalysis = async (analysis) => {
    stored = analysis;
  };
  const retry = await startSavedTripAnalysis(store, 'driver', 'trip').completion;
  assert.equal(retry.status, 'insufficient-data');
  assert.equal(stored.status, 'insufficient-data');
  await s.reports.flush('owner');
  assert.deepEqual(
    s.reportsOnDisk().map((raw) => JSON.parse(raw).status),
    ['failed', 'insufficient-data'],
  );
});

test('report persistence failure does not turn a successfully saved analysis into a failure', async () => {
  const s = setup();
  s.deps.storage.setItem = async () => {
    throw Error('disk full');
  };
  let saved = false;
  const result = await startSavedTripAnalysis(
    {
      beginAttempt: s.reports.begin,
      getTrip: async () => trip,
      replaceAnalysis: async () => {
        saved = true;
      },
    },
    'driver',
    'trip',
  ).completion;
  assert.equal(saved, true);
  assert.equal(result.status, 'insufficient-data');
});

test('reopening with a backward device clock still orders a newer local retry after its earlier attempt', async () => {
  const s = setup();
  await s.reports.begin('driver', 'trip');
  await s.reports.flush('owner');
  const reopened = createAnalysisAttemptReports({ ...s.deps, now: () => 1 });
  await reopened.begin('driver', 'trip');
  await reopened.flush('owner');
  const attempts = s.reportsOnDisk().map((raw) => JSON.parse(raw));
  assert.equal(attempts.length, 2);
  assert.ok(attempts[1].startedAt > attempts[0].startedAt);
});
