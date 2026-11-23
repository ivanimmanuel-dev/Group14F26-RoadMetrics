import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createCsvTestTrip } from '../src/fixtures/csv-test-trip.ts';
import { calculateTripStatistics } from '../src/lib/trip-statistics.ts';
import { validateTripQuality } from '../src/lib/trip-quality.ts';

const required = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'ROADMETRICS_TEST_EMAIL_A',
  'ROADMETRICS_TEST_PASSWORD_A',
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length || process.env.ROADMETRICS_VERIFY_WRITES !== 'allow-test-records') {
  console.error(
    'Configure the private verification environment and ROADMETRICS_VERIFY_WRITES=allow-test-records. See docs/setup.md#verification.',
  );
  process.exit(1);
}
const url = process.env.EXPO_PUBLIC_SUPABASE_URL,
  key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.ok(key.startsWith('sb_publishable_'), 'Use a publishable key, never privileged credentials');
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};
const client = createClient(url, key, options);
const profileId = randomUUID(),
  tripIds = [];
let signedIn = false,
  registered = false,
  failure;
async function result(request) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}
const iso = (value) => (value === null ? null : new Date(value).toISOString());
async function reopen(db, id) {
  const row = await result(
    db.from('trips').select('*').eq('driver_profile_id', profileId).eq('id', id).single(),
  );
  const readings = [];
  // Deliberately use small pages to exercise ordering across page boundaries.
  for (let offset = 0; ; offset += 100) {
    const page = await result(
      db
        .from('readings')
        .select('*')
        .eq('trip_id', id)
        .order('sequence')
        .range(offset, offset + 99),
    );
    readings.push(...page);
    if (page.length < 100) break;
  }
  return {
    id: row.id,
    driverProfileId: row.driver_profile_id,
    startedAt: iso(row.started_at),
    endedAt: iso(row.ended_at),
    source: row.source,
    status: row.status,
    isExample: row.is_example,
    interruptions: row.interruptions ?? [],
    samples: readings.map((reading) => ({
      sequence: reading.sequence,
      observedAt: iso(reading.observed_at),
      latitude: reading.latitude,
      longitude: reading.longitude,
      speed: reading.speed,
      speedUnit: reading.speed_unit,
      source: reading.source,
      qualityFlags: reading.quality_flags,
    })),
  };
}
function normalized(trip) {
  return {
    ...trip,
    startedAt: iso(trip.startedAt),
    endedAt: iso(trip.endedAt),
    interruptions: trip.interruptions ?? [],
    samples: trip.samples.map((sample) => ({ ...sample, observedAt: iso(sample.observedAt) })),
  };
}
try {
  const { data, error } = await client.auth.signInWithPassword({
    email: process.env.ROADMETRICS_TEST_EMAIL_A,
    password: process.env.ROADMETRICS_TEST_PASSWORD_A,
  });
  if (error || !data.session)
    throw new Error('Test account A could not sign in. Check its private credentials.');
  signedIn = true;
  await result(
    client
      .from('accounts')
      .upsert({ id: data.user.id }, { onConflict: 'id', ignoreDuplicates: true }),
  );
  registered = true;
  await result(
    client
      .from('driver_profiles')
      .insert({
        id: profileId,
        account_id: data.user.id,
        display_name: 'CSV verification (temporary)',
      }),
  );
  const fresh = createClient(url, key, {
    ...options,
    global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
  });
  for (const incomplete of [false, true]) {
    const id = randomUUID();
    tripIds.push(id);
    const trip = createCsvTestTrip({ id, driverProfileId: profileId });
    if (incomplete) {
      trip.samples[10].speed = null;
      trip.samples[20].latitude = null;
    }
    const expected = normalized(trip),
      before = JSON.stringify(trip);
    const expectedQuality = validateTripQuality(expected);
    if (incomplete) {
      assert.ok(expectedQuality.samples[10].qualityFlags.includes('unavailable-speed'));
      assert.ok(expectedQuality.samples[20].qualityFlags.includes('invalid-coordinates'));
      assert.equal(expectedQuality.intervals[9].routeEligible, true);
      assert.equal(expectedQuality.intervals[9].accelerationEligible, false);
      assert.equal(expectedQuality.intervals[19].routeEligible, false);
    } else {
      assert.deepEqual(calculateTripStatistics(expected), {
        durationSeconds: 662,
        maximumSpeedKmh: 83.7,
      });
      assert.deepEqual(
        expectedQuality.gaps.map((gap) => gap.toSequence),
        [1, 265, 323, 326, 559, 569],
      );
      assert.equal(
        expectedQuality.intervals.filter((interval) => interval.routeEligible).length,
        615,
      );
      assert.equal(expectedQuality.coverage, 1);
      assert.equal(trip.samples.filter((sample) => sample.speed === 0).length, 64);
    }
    // Repeating the same save is also an identity/reading duplication check.
    for (let attempt = 0; attempt < 2; attempt++) {
      await result(client.rpc('save_trip', { payload: trip }));
      const restored = await reopen(fresh, id);
      assert.equal(restored.samples.length, 622);
      assert.deepEqual(
        restored,
        expected,
        'Every reading, order, unit, null, label and timestamp must survive',
      );
      assert.deepEqual(calculateTripStatistics(restored), calculateTripStatistics(expected));
      assert.deepEqual(
        validateTripQuality(restored),
        expectedQuality,
        'All quality flags and interval eligibility must survive',
      );
      const rows = await result(
        fresh.from('trips').select('id').eq('driver_profile_id', profileId).eq('id', id),
      );
      assert.equal(rows.length, 1);
    }
    assert.equal(
      JSON.stringify(trip),
      before,
      'Save and validation must not mutate the source trip',
    );
  }
} catch (error) {
  failure = error;
  console.error(`FAIL: ${error.message}`);
} finally {
  if (registered) {
    try {
      for (const id of tripIds) {
        await result(client.from('trips').delete().eq('id', id));
        assert.deepEqual(await result(client.from('trips').select('id').eq('id', id)), []);
      }
      await result(client.from('driver_profiles').delete().eq('id', profileId));
      assert.deepEqual(
        await result(client.from('driver_profiles').select('id').eq('id', profileId)),
        [],
      );
    } catch {
      failure ??= new Error('Cleanup incomplete');
      console.error(
        `Cleanup incomplete for temporary profile ${profileId}, trips ${tripIds.join(', ')}.`,
      );
    }
  }
  if (signedIn) await client.auth.signOut({ scope: 'local' });
}
if (!failure)
  console.log(
    'PASS: complete and incomplete synthetic CSVs; every one of 622 readings preserved through repeated save and fresh-client reopen; 662 seconds; 83.7 km/h; duplicate timestamps, null readings and interval eligibility preserved; one trip per ID; temporary record cleanup confirmed.',
  );
process.exitCode = failure ? 1 : 0;
