import { DeletedTripError } from '../../src/lib/pending-trip-store.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCsvTestTripLoader } from '../../src/lib/csv-test-trip-loader.ts';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function harness() {
  const values = new Map(),
    saved = [];
  let counter = 0;
  let profile = { id: 'driver-A', accountId: 'account-A' };
  const deps = {
    profile: async () => profile,
    storage: {
      async getItem(k) {
        return values.get(k) ?? null;
      },
      async setItem(k, v) {
        values.set(k, v);
      },
    },
    uuid: () => id(++counter),
    saveTrip: async (trip, owner) => {
      saved.push({ trip, owner });
    },
  };
  return {
    deps,
    values,
    saved,
    loader: createCsvTestTripLoader(deps),
    switchTo(p) {
      profile = p;
    },
    get ids() {
      return counter;
    },
  };
}
test('passes all CSV readings to the existing save callback for the selected profile and owner', async () => {
  const h = harness();
  const t = await h.loader.load();
  assert.equal(t.samples.length, 622);
  assert.equal(t.driverProfileId, 'driver-A');
  assert.equal(t.isExample, true);
  assert.equal(t.source, 'csv');
  assert.equal(h.saved[0].owner, 'account-A');
  assert.equal(h.saved[0].trip, t);
});
test('rapid loads share one pending operation and one upload', async () => {
  const h = harness();
  const first = h.loader.load(),
    second = h.loader.load();
  assert.equal(first, second);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.id, b.id);
  assert.equal(h.saved.length, 1);
  assert.equal(h.ids, 1);
});
test('a failed upload retains the fixture identity through a new loader instance', async () => {
  const h = harness();
  h.deps.saveTrip = async () => {
    throw Error('offline');
  };
  await assert.rejects(h.loader.load(), /offline/);
  const original = [...h.values.values()][0];
  h.deps.saveTrip = async (trip, owner) => {
    h.saved.push({ trip, owner });
  };
  const reopened = createCsvTestTripLoader(h.deps);
  const t = await reopened.load();
  assert.equal(t.id, original);
  assert.equal(h.ids, 1);
});
test('successful repeated loads and reopening reuse the same trip without duplicate identities', async () => {
  const h = harness();
  const a = await h.loader.load(),
    b = await h.loader.load(),
    c = await createCsvTestTripLoader(h.deps).load();
  assert.equal(a.id, b.id);
  assert.equal(a.id, c.id);
  assert.equal(h.ids, 1);
});
test('different profiles and accounts receive separately scoped identities', async () => {
  const h = harness();
  const a = await h.loader.load();
  h.switchTo({ id: 'driver-B', accountId: 'account-A' });
  const b = await h.loader.load();
  h.switchTo({ id: 'driver-A', accountId: 'account-B' });
  const c = await h.loader.load();
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
  assert.deepEqual(
    h.saved.map((s) => s.owner),
    ['account-A', 'account-A', 'account-B'],
  );
});
test('overlapping remounted loaders allocate one stable ID', async () => {
  const h = harness();
  const a = h.loader.load(),
    b = createCsvTestTripLoader(h.deps).load();
  const trips = await Promise.all([a, b]);
  assert.equal(trips[0].id, trips[1].id);
  assert.equal(h.ids, 1);
});
test('account or selected-profile changes during preparation prevent an upload', async () => {
  const h = harness();
  const set = h.deps.storage.setItem;
  h.deps.storage.setItem = async (k, v) => {
    await set(k, v);
    h.switchTo({ id: 'driver-B', accountId: 'account-B' });
  };
  await assert.rejects(h.loader.load(), /changed/);
  assert.equal(h.saved.length, 0);
});
test('storage failure prevents sending a trip whose retry identity was not retained', async () => {
  const h = harness();
  h.deps.storage.setItem = async () => {
    throw Error('disk full');
  };
  await assert.rejects(h.loader.load(), /disk full/);
  assert.equal(h.saved.length, 0);
});
test('a corrupt cached identity is retained and never replaced or uploaded', async () => {
  const h = harness();
  await h.loader.load();
  const key = [...h.values.keys()][0];
  h.values.set(key, 'bad-id');
  await assert.rejects(h.loader.load(), /invalid/);
  assert.equal(h.values.get(key), 'bad-id');
  assert.equal(h.saved.length, 1);
});
test('missing profile/account and invalid UUID generation are readable failures', async () => {
  const h = harness();
  h.switchTo({ id: '', accountId: '' });
  await assert.rejects(h.loader.load(), /owned driver/);
  h.switchTo({ id: 'driver-A', accountId: 'account-A' });
  h.deps.uuid = () => '';
  await assert.rejects(h.loader.load(), /identity/);
  assert.equal(h.saved.length, 0);
});

test('a confirmed deleted fixture is imported with a fresh persistent ID', async () => {
  const h = harness();
  const old = await h.loader.load();
  h.deps.saveTrip = async (trip, owner) => {
    if (trip.id === old.id) throw new DeletedTripError();
    h.saved.push({ trip, owner });
  };
  const fresh = await h.loader.load();
  assert.notEqual(fresh.id, old.id);
  assert.equal(h.ids, 2);
  const reopened = await createCsvTestTripLoader(h.deps).load();
  assert.equal(reopened.id, fresh.id);
});

test('overlapping reimports of a deleted fixture allocate only one replacement', async () => {
  const h = harness();
  const old = await h.loader.load();
  h.deps.saveTrip = async (trip) => {
    if (trip.id === old.id) throw new DeletedTripError();
  };
  const [a, b] = await Promise.all([h.loader.load(), createCsvTestTripLoader(h.deps).load()]);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, old.id);
  assert.equal(h.ids, 2);
});

test('an offline retry after replacement retains the new ID', async () => {
  const h = harness();
  const old = await h.loader.load();
  h.deps.saveTrip = async (trip) => {
    if (trip.id === old.id) throw new DeletedTripError();
    throw Error('offline');
  };
  await assert.rejects(h.loader.load(), /offline/);
  h.deps.saveTrip = async () => {};
  const fresh = await h.loader.load();
  assert.notEqual(fresh.id, old.id);
  assert.equal(h.ids, 2);
});
