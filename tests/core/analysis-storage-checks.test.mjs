import test from 'node:test';
import assert from 'node:assert/strict';
import { createCsvTestTrip } from '../../src/fixtures/csv-test-trip.ts';
import { analyzeTrip, PROTOTYPE_ANALYSIS_POLICY } from '../../src/lib/driving-analysis.ts';
import {
  canonical,
  verifyForeignAccess,
  verifyReplacement,
} from '../../scripts/lib/analysis-storage-checks.mjs';

const trip = createCsvTestTrip({ id: 'test-trip', driverProfileId: 'test-profile' });
const original = analyzeTrip(trip);
const replacement = analyzeTrip(trip, {
  ...PROTOTYPE_ANALYSIS_POLICY,
  version: 'verification',
  speedThresholdKmh: 100,
});
const denied = () => {
  throw Object.assign(new Error('denied'), { code: '42501' });
};
// This double tests that the verifier detects contract violations. It does not
// execute SQL or provide evidence that deployed database RLS/rollback passes.
function memoryStore({ leaveOldEvents = false, loseOnFailure = false, wrongReopen = false } = {}) {
  let value,
    rows = { analyses: [], events: [] },
    sequence = 0;
  return {
    async replace(next) {
      if (next.events.some((event) => !event.intervals.length)) {
        if (loseOnFailure) rows.events = [];
        throw Object.assign(new Error('event constraint'), { code: '23514' });
      }
      value = structuredClone(next);
      rows = {
        analyses: [{ id: 'current', trip_id: next.tripId }],
        events: [
          ...(leaveOldEvents ? rows.events : []),
          ...next.events.map((event) => ({ ...event, id: `event-${++sequence}` })),
        ],
      };
    },
    async reopen() {
      return wrongReopen ? { ...value, score: 0 } : structuredClone(value);
    },
    async snapshot() {
      return structuredClone(rows);
    },
  };
}
test('timestamp comparison normalizes database offsets without mutating evidence', () => {
  const input = {
    startedAt: '2026-09-12T16:00:00+00:00',
    events: [{ endedAt: '2026-09-12T16:11:02Z' }],
  };
  assert.equal(canonical(input).startedAt, '2026-09-12T16:00:00.000Z');
  assert.equal(input.startedAt, '2026-09-12T16:00:00+00:00');
});
test('replacement checker accepts full reopen and atomic rollback contract', async () => {
  const snapshot = await verifyReplacement(memoryStore(), original, replacement);
  assert.equal(snapshot.analyses.length, 1);
  assert.equal(snapshot.events.length, 1);
});
for (const [label, options] of [
  ['stale event sets', { leaveOldEvents: true }],
  ['lost rows after failed replacement', { loseOnFailure: true }],
  ['incorrect reopened results', { wrongReopen: true }],
])
  test(`replacement checker rejects ${label}`, async () => {
    await assert.rejects(verifyReplacement(memoryStore(options), original, replacement));
  });
function foreign(overrides = {}) {
  const snapshot = { analyses: [{ id: 'owned-analysis' }], events: [{ id: 'owned-event' }] };
  return {
    snapshot,
    adapter: {
      readRpc: async () => null,
      readAnalyses: async () => [],
      readEvents: async () => [],
      replaceRpc: async () => denied(),
      insertAnalysis: async () => denied(),
      insertEvent: async () => denied(),
      updateAnalysis: async () => [],
      deleteAnalysis: async () => [],
      updateEvents: async () => [],
      deleteEvents: async () => [],
      ownerSnapshot: async () => snapshot,
      ...overrides,
    },
  };
}
test('foreign checker accepts hidden reads and forbidden writes', async () => {
  const { adapter, snapshot } = foreign();
  await verifyForeignAccess(adapter, snapshot);
});
for (const [operation, value] of [
  ['readRpc', {}],
  ['readAnalyses', [{ id: 'leaked' }]],
  ['readEvents', [{ id: 'leaked' }]],
  ['replaceRpc', undefined],
  ['updateAnalysis', [{ id: 'changed' }]],
  ['deleteAnalysis', [{ id: 'deleted' }]],
  ['updateEvents', [{ id: 'changed' }]],
  ['deleteEvents', [{ id: 'deleted' }]],
  ['insertAnalysis', undefined],
  ['insertEvent', undefined],
  ['ownerSnapshot', { analyses: [], events: [] }],
]) {
  test(`foreign checker rejects a broken ${operation} contract`, async () => {
    const { adapter, snapshot } = foreign({ [operation]: async () => value });
    await assert.rejects(verifyForeignAccess(adapter, snapshot));
  });
}
