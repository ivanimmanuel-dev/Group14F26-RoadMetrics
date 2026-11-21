// Controlled, non-location fixtures. Run --plan without credentials to inspect them.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { analyzeTrip } from '../src/lib/driving-analysis.ts';
import { createDrivingProgressReader } from '../src/storage/driving-progress-reader.ts';
const profileId = '10800000-0000-4000-8000-000000000001';
const profileName = 'Progress check (synthetic)';
const dates = { startDate: '2026-11-19', endDate: '2026-11-19' };
const trips = [
  { id: '10800000-0000-4000-8000-000000000002', start: '2026-11-19T17:00:00Z', speed: 10, score: 100 },
  { id: '10800000-0000-4000-8000-000000000003', start: '2026-11-18T17:00:00Z', speed: 30, score: 96 },
].map(value => {
  const start = Date.parse(value.start);
  const trip = { id: value.id, driverProfileId: profileId, source: 'csv', isExample: false, status: 'saved',
    startedAt: new Date(start).toISOString(), endedAt: new Date(start + 120_000).toISOString(), interruptions: [],
    samples: Array.from({ length: 121 }, (_, sequence) => ({ sequence, observedAt: new Date(start + sequence * 1000).toISOString(),
      latitude: 0, longitude: 0, speed: value.speed, speedUnit: 'm/s', source: 'csv', qualityFlags: [] })) };
  const analysis = analyzeTrip(trip);
  assert.equal(analysis.status, 'complete'); assert.equal(analysis.score, value.score);
  return { trip, analysis };
});
const action = process.argv[2] ?? '--verify';
assert.ok(['--plan', '--setup', '--verify'].includes(action), 'Use --plan, --setup or --verify');
if (action === '--plan') {
  console.log(JSON.stringify({ profile: profileName, dates, selected: 100, previous: 96, change: 4,
    tripCountPerPeriod: 1, readingsPerTrip: 121, secondsPerTrip: 120, realLocationData: false,
    note: 'Non-example imports are included in progress; keep this synthetic profile separate from real driving.' }));
} else {
  for (const key of ['EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY','ROADMETRICS_TEST_EMAIL_B','ROADMETRICS_TEST_PASSWORD_B']) {
    assert.ok(process.env[key], 'Missing private test-account configuration.');
  }
  const client = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const login = await client.auth.signInWithPassword({ email: process.env.ROADMETRICS_TEST_EMAIL_B, password: process.env.ROADMETRICS_TEST_PASSWORD_B });
  if (login.error || !login.data.session) throw Error('Test account could not sign in.');
  try {
    const check = await client.from('driver_profiles').select('id,account_id,display_name').eq('id', profileId).maybeSingle();
    if (check.error) throw Error('Could not check synthetic profile.');
    if (check.data) {
      assert.equal(check.data.account_id, login.data.user.id); assert.equal(check.data.display_name, profileName);
    } else {
      assert.equal(action, '--setup', 'Synthetic profile is not set up.');
      const created = await client.from('driver_profiles').insert({ id: profileId, account_id: login.data.user.id, display_name: profileName });
      if (created.error) throw Error('Could not create isolated synthetic profile.');
    }
    if (action === '--setup') for (const { trip, analysis } of trips) {
      const saved = await client.rpc('save_trip', { payload: trip });
      if (saved.error) throw Error('Synthetic trip could not be saved.');
      const analysed = await client.rpc('replace_trip_analysis', { payload: analysis });
      if (analysed.error) throw Error('Synthetic analysis could not be saved.');
    }
    const result = await createDrivingProgressReader(client)(profileId, dates);
    assert.equal(result.selected.tripCount, 1); assert.equal(result.previous.tripCount, 1);
    assert.equal(result.selected.averageScore, 100); assert.equal(result.previous.averageScore, 96);
    assert.equal(result.averageScoreChange, 4); assert.equal(result.comparable, true);
    assert.equal(result.selected.recordedDurationSeconds, 120);
    assert.equal(result.previous.eventCounts['speed-threshold'], 1);
    console.log('PASS: isolated synthetic profile has one trip per period, stored averages 100 and 96, and a +4 comparison. Only fixed fictional coordinates are stored.');
  } finally { await client.auth.signOut({ scope: 'local' }); }
}
