import assert from 'node:assert/strict';

// Postgres emits timestamptz with +00:00; the app uses equivalent ISO Z strings.
export function canonical(value, key = '') {
  if (Array.isArray(value)) return value.map((item) => canonical(item));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, canonical(item, name)]),
    );
  return typeof value === 'string' && ['startedAt', 'endedAt'].includes(key)
    ? new Date(value).toISOString()
    : value;
}

export async function verifyReplacement(store, original, replacement) {
  await store.replace(original);
  assert.deepEqual(
    canonical(await store.reopen()),
    canonical(original),
    'Fresh-client reopen must match the full CSV analysis',
  );
  const initial = await store.snapshot();
  assert.equal(initial.analyses.length, 1, 'Exactly one current analysis is required');
  assert.equal(initial.events.length, original.events.length);
  await store.replace(replacement);
  assert.deepEqual(
    canonical(await store.reopen()),
    canonical(replacement),
    'Reanalysis must replace the complete result',
  );
  const replaced = await store.snapshot();
  assert.equal(replaced.analyses.length, 1, 'Reanalysis must not create another current row');
  assert.equal(
    replaced.analyses[0].id,
    initial.analyses[0].id,
    'Replacement preserves the current analysis identity',
  );
  assert.equal(replaced.events.length, replacement.events.length, 'Old events must be removed');
  await store.replace(original);
  const beforeFailure = await store.snapshot();
  // The RPC upserts and deletes before inserting events. An empty evidence array
  // reaches that last INSERT and fails its CHECK, exercising transaction rollback.
  assert.ok(original.events.length > 0, 'Rollback probe requires a real event');
  const bad = structuredClone(original);
  bad.policy.version += '-rollback-probe';
  bad.events = bad.events.map((event) => ({
    ...event,
    ruleVersion: bad.policy.version,
    intervals: [],
  }));
  await assert.rejects(
    store.replace(bad),
    (error) => error.code === '23514',
    'The late event CHECK must reject the replacement',
  );
  assert.deepEqual(
    await store.snapshot(),
    beforeFailure,
    'Failed replacement must preserve prior rows and event IDs',
  );
  assert.deepEqual(
    canonical(await store.reopen()),
    canonical(original),
    'Prior result must remain readable after failure',
  );
  return beforeFailure;
}

export async function verifyForeignAccess(adapter, snapshot) {
  assert.equal(await adapter.readRpc(), null, 'Foreign RPC read must be hidden');
  assert.deepEqual(await adapter.readAnalyses(), [], 'Foreign analysis rows must be hidden');
  assert.deepEqual(await adapter.readEvents(), [], 'Foreign event rows must be hidden');
  await assert.rejects(
    adapter.replaceRpc(),
    (error) => error.code === '42501',
    'Foreign replacement must be forbidden',
  );
  for (const operation of ['updateAnalysis', 'deleteAnalysis', 'updateEvents', 'deleteEvents']) {
    assert.deepEqual(await adapter[operation](), [], `${operation} must not affect foreign rows`);
  }
  for (const operation of ['insertAnalysis', 'insertEvent']) {
    await assert.rejects(
      adapter[operation](),
      (error) => error.code === '42501',
      `${operation} must be forbidden by RLS`,
    );
  }
  assert.deepEqual(
    await adapter.ownerSnapshot(),
    snapshot,
    'Foreign attempts must not alter the owner result',
  );
}
