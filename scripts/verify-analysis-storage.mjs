import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createCsvTestTrip } from '../src/fixtures/csv-test-trip.ts';
import { analyzeTrip, PROTOTYPE_ANALYSIS_POLICY } from '../src/lib/driving-analysis.ts';
import { verifyForeignAccess, verifyReplacement } from './lib/analysis-storage-checks.mjs';

const required = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'ROADMETRICS_TEST_EMAIL_A',
  'ROADMETRICS_TEST_PASSWORD_A',
  'ROADMETRICS_TEST_EMAIL_B',
  'ROADMETRICS_TEST_PASSWORD_B',
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(
    `Missing environment variables: ${missing.join(', ')}. See docs/setup.md#verification.`,
  );
  process.exit(1);
}
if (process.env.ROADMETRICS_VERIFY_WRITES !== 'allow-test-records') {
  console.error(
    'Set ROADMETRICS_VERIFY_WRITES=allow-test-records to create and clean up isolated synthetic test records.',
  );
  process.exit(1);
}
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.ok(
  key.startsWith('sb_publishable_'),
  'Use a publishable key, never a privileged secret/service-role key',
);
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};
const clients = [];
const created = [];

async function result(request) {
  const { data, error } = await request;
  if (error) {
    const failure = new Error(error.message);
    failure.code = error.code;
    throw failure;
  }
  return data;
}
async function login(suffix) {
  const client = createClient(url, key, options);
  const { data, error } = await client.auth.signInWithPassword({
    email: process.env[`ROADMETRICS_TEST_EMAIL_${suffix}`],
    password: process.env[`ROADMETRICS_TEST_PASSWORD_${suffix}`],
  });
  if (error || !data.session)
    throw new Error(
      `Test account ${suffix} could not sign in. Check its private credentials and confirmation status.`,
    );
  clients.push(client);
  return { client, user: data.user.id, token: data.session.access_token };
}
function store(account, trip) {
  // New client, same authenticated identity, no app cache or persisted session.
  const reopened = createClient(url, key, {
    ...options,
    global: { headers: { Authorization: `Bearer ${account.token}` } },
  });
  return {
    replace: (payload) => result(account.client.rpc('replace_trip_analysis', { payload })),
    reopen: () =>
      result(
        reopened.rpc('get_trip_analysis', { profile_id: trip.driverProfileId, trip_id: trip.id }),
      ),
    async snapshot() {
      const analyses = await result(
        account.client.from('trip_analysis').select('*').eq('trip_id', trip.id),
      );
      const events = analyses.length
        ? await result(
            account.client
              .from('driving_events')
              .select('*')
              .eq('analysis_id', analyses[0].id)
              .order('event_index'),
          )
        : [];
      return { analyses, events };
    },
  };
}
async function seed(account) {
  await result(
    account.client
      .from('accounts')
      .upsert({ id: account.user }, { onConflict: 'id', ignoreDuplicates: true }),
  );
  const profile = {
    id: randomUUID(),
    account_id: account.user,
    display_name: 'Analysis verification (temporary)',
  };
  const tripId = randomUUID();
  // Register cleanup before the first request: an ambiguous response can still
  // mean the insert committed. These UUIDs were generated only for this run.
  created.push({ client: account.client, profileId: profile.id, tripId });
  await result(account.client.from('driver_profiles').insert(profile));
  const trip = createCsvTestTrip({ id: tripId, driverProfileId: profile.id });
  await result(account.client.rpc('save_trip', { payload: trip }));
  return trip;
}
function foreignAdapter(stranger, trip, original, ownerStore, snapshot) {
  const db = stranger.client;
  const analysisId = snapshot.analyses[0].id;
  const { id: _analysisId, ...analysisRow } = snapshot.analyses[0];
  const { id: _eventId, ...eventRow } = snapshot.events[0];
  return {
    readRpc: () =>
      result(db.rpc('get_trip_analysis', { profile_id: trip.driverProfileId, trip_id: trip.id })),
    replaceRpc: () => result(db.rpc('replace_trip_analysis', { payload: original })),
    readAnalyses: () => result(db.from('trip_analysis').select('*').eq('trip_id', trip.id)),
    readEvents: () => result(db.from('driving_events').select('*').eq('analysis_id', analysisId)),
    updateAnalysis: () =>
      result(db.from('trip_analysis').update({ score: 0 }).eq('id', analysisId).select('id')),
    deleteAnalysis: () =>
      result(db.from('trip_analysis').delete().eq('id', analysisId).select('id')),
    updateEvents: () =>
      result(
        db
          .from('driving_events')
          .update({ peak_value: 0 })
          .eq('analysis_id', analysisId)
          .select('id'),
      ),
    deleteEvents: () =>
      result(db.from('driving_events').delete().eq('analysis_id', analysisId).select('id')),
    insertAnalysis: () => result(db.from('trip_analysis').insert(analysisRow)),
    insertEvent: () => result(db.from('driving_events').insert({ ...eventRow, event_index: 999 })),
    ownerSnapshot: ownerStore.snapshot,
  };
}

let failure;
try {
  const a = await login('A'),
    b = await login('B');
  assert.notEqual(a.user, b.user, 'Two distinct authenticated accounts are required');
  const tripA = await seed(a),
    tripB = await seed(b);
  for (const [owner, stranger, trip] of [
    [a, b, tripA],
    [b, a, tripB],
  ]) {
    const original = analyzeTrip(trip);
    assert.equal(original.status, 'complete');
    assert.equal(original.score, 96);
    assert.equal(original.events.length, 1);
    const replacement = analyzeTrip(trip, {
      ...PROTOTYPE_ANALYSIS_POLICY,
      version: `${PROTOTYPE_ANALYSIS_POLICY.version}-verification`,
      speedThresholdKmh: 100,
    });
    assert.equal(replacement.events.length, 0);
    const owned = store(owner, trip);
    const snapshot = await verifyReplacement(owned, original, replacement);
    await verifyForeignAccess(foreignAdapter(stranger, trip, original, owned, snapshot), snapshot);
  }
} catch (error) {
  failure = error;
  console.error(`FAIL: ${error.message}`);
} finally {
  for (const record of created.reverse()) {
    try {
      await result(record.client.from('trips').delete().eq('id', record.tripId));
      await result(record.client.from('driver_profiles').delete().eq('id', record.profileId));
      assert.deepEqual(
        await result(record.client.from('trips').select('id').eq('id', record.tripId)),
        [],
        'Temporary trip cleanup must be confirmed',
      );
      assert.deepEqual(
        await result(record.client.from('driver_profiles').select('id').eq('id', record.profileId)),
        [],
        'Temporary profile cleanup must be confirmed',
      );
    } catch {
      failure ??= new Error('Test record cleanup failed');
      console.error(
        `Cleanup incomplete for temporary profile ${record.profileId}, trip ${record.tripId}. Remove only these test records after reconnecting.`,
      );
    }
  }
  // Local sign-out only; do not revoke the user's sessions on other devices.
  for (const client of clients) await client.auth.signOut({ scope: 'local' });
}
if (!failure)
  console.log(
    'PASS: two authenticated accounts; synthetic CSV reopen; one current row; matching replaced event sets; late-failure rollback; foreign RPC/direct-table reads, inserts, updates and deletes blocked in both directions; temporary record cleanup confirmed.',
  );
process.exitCode = failure ? 1 : 0;
