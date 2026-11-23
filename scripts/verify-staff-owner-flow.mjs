// Called only by the isolated PostgreSQL acceptance runner; never targets Supabase.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createAnalysisAttemptReports } from '../src/lib/analysis-attempts.ts';
import { startSavedTripAnalysis } from '../src/storage/saved-trip-analysis.ts';

const container = 'roadmetrics-task112-db',
  database = 'roadmetrics_task112_test';
const metadata = JSON.parse(
  execFileSync('docker', ['inspect', container], { encoding: 'utf8' }),
)[0];
assert.equal(metadata.Config.Labels['roadmetrics.task'], '112');
assert.equal(metadata.HostConfig.NetworkMode, 'none');
assert.ok(
  !metadata.HostConfig.PortBindings || Object.keys(metadata.HostConfig.PortBindings).length === 0,
);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;
function sql(owner, query) {
  const prefix = `SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${id(owner)}', false);`;
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-X',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      database,
    ],
    { input: prefix + query, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  )
    .trim()
    .split('\n')
    .at(-1);
}
const rpc = (owner, name, payload) =>
  sql(owner, `SELECT public.${name}(${literal(JSON.stringify(payload))}::jsonb);`);
const profile = id(11);
const fixtures = [301, 302, 303].map((n) => {
  const seconds = n === 302 ? 3 : 120,
    started = Date.parse('2026-11-22T17:00:00Z');
  return {
    id: id(n),
    driverProfileId: profile,
    startedAt: new Date(started).toISOString(),
    endedAt: new Date(started + seconds * 1000).toISOString(),
    status: 'saved',
    source: 'csv',
    isExample: true,
    interruptions: [],
    samples: Array.from({ length: seconds + 1 }, (_, sequence) => ({
      sequence,
      observedAt: new Date(started + sequence * 1000).toISOString(),
      latitude: 0,
      longitude: 0,
      speed: 10,
      speedUnit: 'm/s',
      source: 'csv',
      qualityFlags: [],
    })),
  };
});
for (const trip of fixtures) rpc(1, 'save_trip', trip);
const disk = new Map();
let next = 400,
  offline = false;
const reports = createAnalysisAttemptReports({
  currentOwner: async () => id(1),
  uuid: () => id(++next),
  now: () => Date.parse('2026-11-22T18:00:00Z'),
  storage: {
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => {
      disk.set(key, value);
    },
    removeItem: async (key) => {
      disk.delete(key);
    },
    getAllKeys: async () => [...disk.keys()],
  },
  report: async (_, attempt) => {
    if (offline) throw Error('controlled offline reporting');
    return rpc(1, 'report_analysis_attempt', attempt) === 't';
  },
});
let failSave = false,
  hold = null;
const store = {
  beginAttempt: reports.begin,
  async getTrip(driverProfileId, tripId) {
    if (hold) await hold;
    const result = sql(
      1,
      `SELECT jsonb_build_object('id',t.id,'driverProfileId',t.driver_profile_id,
      'startedAt',t.started_at,'endedAt',t.ended_at,'source',t.source,'status',t.status,'isExample',t.is_example,
      'samples',(SELECT jsonb_agg(jsonb_build_object('sequence',r.sequence,'observedAt',r.observed_at,
        'latitude',r.latitude,'longitude',r.longitude,'speed',r.speed,'speedUnit',r.speed_unit,
        'source',r.source,'qualityFlags',r.quality_flags) ORDER BY r.sequence) FROM public.readings r WHERE r.trip_id=t.id))
      FROM public.trips t WHERE t.id=${literal(tripId)} AND t.driver_profile_id=${literal(driverProfileId)};`,
    );
    return JSON.parse(result);
  },
  async replaceAnalysis(analysis) {
    if (failSave) throw Error('controlled replacement failure');
    rpc(1, 'replace_trip_analysis', analysis);
  },
};
async function run(trip) {
  const outcome = await startSavedTripAnalysis(store, profile, trip.id).completion;
  await reports.flush(id(1));
  return outcome;
}
function totals() {
  return JSON.parse(sql(3, "SELECT public.staff_activity_totals('2026-11-22','2026-11-22');"));
}
function expectCounts(expected) {
  const value = totals();
  for (const [key, count] of Object.entries(expected)) assert.equal(value[key], count, key);
  assert.equal(value.allTripsHaveReports, true);
  assert.equal(value.unreportedTrips, 0);
  return value;
}
assert.equal((await run(fixtures[0])).status, 'complete');
assert.equal((await run(fixtures[1])).status, 'insufficient-data');
failSave = true;
assert.equal((await run(fixtures[2])).status, 'failed');
expectCounts({
  trips: 3,
  completeAnalyses: 1,
  insufficientAnalyses: 1,
  missingAnalyses: 1,
  reportedFailedTrips: 1,
  reportedPendingTrips: 0,
  failedTrips: 1,
});
console.log(
  'PASS: actual saved-trip analysis and durable reports yield complete, insufficient and failed staff totals',
);

failSave = false;
let resume, started;
hold = new Promise((resolve) => {
  resume = resolve;
});
const entered = new Promise((resolve) => {
  started = resolve;
});
const retry = startSavedTripAnalysis(
  {
    ...store,
    getTrip: async (...args) => {
      started();
      return store.getTrip(...args);
    },
  },
  profile,
  fixtures[2].id,
);
await entered;
await reports.flush(id(1));
expectCounts({
  completeAnalyses: 1,
  missingAnalyses: 1,
  reportedFailedTrips: 0,
  reportedPendingTrips: 1,
});
resume();
hold = null;
assert.equal((await retry.completion).status, 'complete');
await reports.flush(id(1));
expectCounts({
  trips: 3,
  completeAnalyses: 2,
  insufficientAnalyses: 1,
  missingAnalyses: 0,
  reportedFailedTrips: 0,
  reportedPendingTrips: 0,
});
assert.equal(
  sql(1, `SELECT count(*) FROM public.analysis_attempts WHERE trip_id=${literal(fixtures[2].id)};`),
  '2',
);
console.log(
  'PASS: retry pending and completion replace the current failure without duplicate trip totals',
);

failSave = true;
assert.equal((await run(fixtures[0])).status, 'failed');
expectCounts({ completeAnalyses: 2, insufficientAnalyses: 1, reportedFailedTrips: 1 });
const saved = () =>
  JSON.parse(sql(1, `SELECT public.get_trip_analysis('${profile}','${fixtures[0].id}');`));
assert.equal(saved().score, 100);
failSave = false;
offline = true;
assert.equal((await run(fixtures[0])).status, 'complete');
assert.equal(saved().score, 100);
assert.ok([...disk.keys()].some((key) => key.startsWith('roadmetrics:analysis-report:')));
// Delayed reporting is not silently presented as new authoritative success.
expectCounts({ completeAnalyses: 2, reportedFailedTrips: 1 });
offline = false;
await reports.flush(id(1));
expectCounts({ completeAnalyses: 2, reportedFailedTrips: 0, reportedPendingTrips: 0 });
assert.ok(![...disk.keys()].some((key) => key.startsWith('roadmetrics:analysis-report:')));
assert.equal(
  sql(
    1,
    `SELECT count(*) FROM public.readings WHERE trip_id IN ('${fixtures[0].id}','${fixtures[1].id}','${fixtures[2].id}');`,
  ),
  '246',
);
assert.equal(sql(2, `SELECT count(*) FROM public.trips WHERE id='${fixtures[0].id}';`), '0');
console.log(
  'PASS: failed replacement preserves the score; offline reports do not break owner success and reconnect updates staff totals',
);
