import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createDrivingProgressReader } from '../src/storage/driving-progress-reader.ts';

const required = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'ROADMETRICS_TEST_EMAIL_A', 'ROADMETRICS_TEST_PASSWORD_A', 'ROADMETRICS_TEST_EMAIL_B', 'ROADMETRICS_TEST_PASSWORD_B'];
if (required.some(name => !process.env[name])) {
  console.error('Missing private test-account configuration. No requests sent.'); process.exit(1);
}
const clients = [];
async function login(suffix) {
  const client = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({
    email: process.env[`ROADMETRICS_TEST_EMAIL_${suffix}`], password: process.env[`ROADMETRICS_TEST_PASSWORD_${suffix}`],
  });
  if (error || !data.session) throw Error(`Test account ${suffix} could not sign in.`);
  clients.push(client); return { client, userId: data.user.id };
}
try {
  const a = await login('A'), b = await login('B');
  assert.notEqual(a.userId, b.userId);
  const { data, error } = await a.client.from('driver_profiles').select('id').eq('account_id', a.userId).order('id');
  if (error || !data?.length) throw Error('The positive owner check needs an existing owned profile.');
  const ownedIds = data.map(row => row.id);
  const existing = await a.client.from('trips').select('driver_profile_id').eq('status', 'saved')
    .eq('is_example', false).in('driver_profile_id', ownedIds).limit(1);
  if (existing.error) throw Error('Could not read the positive-control trip metadata.');
  const profile = existing.data[0]?.driver_profile_id ?? ownedIds[0];
  const read = createDrivingProgressReader(a.client);
  const result = await read(profile, { startDate: '2026-11-01', endDate: '2026-11-18' });
  assert.equal(result.driverProfileId, profile);
  if (existing.data.length) assert.ok(result.selected.realTripCount + result.previous.realTripCount > 0,
    'Existing November demonstration trips must participate in the positive control');
  assert.equal(result.selected.dayCount, 18); assert.equal(result.previous.dayCount, 18);
  for (const period of [result.selected, result.previous]) {
    assert.equal(period.tripCount, period.realTripCount + period.exampleTripCount);
    assert.equal(period.realTripCount, period.missingAnalysisTripCount + period.analysedTripCount);
    assert.equal(period.analysedTripCount, period.scoredTripCount + period.insufficientTripCount + period.invalidScoreTripCount);
  }
  for (const field of ['latitude', 'longitude', 'intervals', 'readings']) {
    assert.ok(!JSON.stringify(result).includes(`"${field}"`));
  }
  const empty = await read(profile, { startDate: '2099-01-01', endDate: '2099-01-01' });
  assert.equal(empty.selected.tripCount, 0); assert.equal(empty.selected.averageScore, null);
  await assert.rejects(createDrivingProgressReader(b.client)(profile, { startDate: '2026-11-01', endDate: '2026-11-18' }), /owned by/);
  console.log('PASS: actual progress reader loaded an owned profile, reconciled period counts, kept empty scores unavailable, omitted route evidence and rejected a foreign account. Existing app data was read only.');
} catch (error) {
  console.error(`FAIL: ${error.message}`); process.exitCode = 1;
} finally {
  for (const client of clients) await client.auth.signOut({ scope: 'local' });
}
