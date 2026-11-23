import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDriverProfileService,
  validateDriverDisplayName,
} from '../../src/lib/driver-profiles.ts';

function harness() {
  let owner = 'account-a';
  const calls = [],
    rows = new Map();
  let counter = 0;
  const repository = {
    async list(id) {
      calls.push(['list', id]);
      return [...rows.values()].filter((p) => p.account_id === id);
    },
    async create(id, name) {
      calls.push(['create', id, name]);
      const p = { id: `profile-${++counter}`, account_id: id, display_name: name };
      rows.set(p.id, p);
      return p;
    },
    async rename(id, profile, name) {
      calls.push(['rename', id, profile, name]);
      const p = rows.get(profile);
      if (p?.account_id !== id) return null;
      const next = { ...p, display_name: name };
      rows.set(profile, next);
      return next;
    },
  };
  const currentOwner = async () => owner;
  return {
    repository,
    rows,
    calls,
    service: createDriverProfileService(repository, currentOwner),
    switchTo(id) {
      owner = id;
    },
  };
}
test('new accounts list no profiles without creating a default as a read side effect', async () => {
  const h = harness();
  assert.deepEqual(await h.service.list(), []);
  assert.deepEqual(h.calls, [['list', 'account-a']]);
});
test('create trims names, preserves Unicode and returns independent database identities', async () => {
  const h = harness(),
    a = await h.service.create('  José  '),
    b = await h.service.create('Second driver');
  assert.equal(a.display_name, 'José');
  assert.notEqual(a.id, b.id);
  assert.deepEqual(
    (await h.service.list()).map((p) => p.id),
    [a.id, b.id],
  );
});
for (const name of ['', '   ', '\t\n', '\u00a0']) {
  test(`blank name ${JSON.stringify(name)} is rejected before reads or writes`, async () => {
    const h = harness();
    await assert.rejects(h.service.create(name), /driver name/);
    await assert.rejects(h.service.rename('profile', name), /driver name/);
    assert.deepEqual(h.calls, []);
  });
}
test('rename retains the profile ID and ownership used by existing trips', async () => {
  const h = harness(),
    p = await h.service.create('Original');
  const existingTrip = { driverProfileId: p.id };
  const changed = await h.service.rename(p.id, ' Renamed ');
  assert.deepEqual(changed, { ...p, display_name: 'Renamed' });
  assert.equal(existingTrip.driverProfileId, changed.id);
  assert.equal(h.rows.size, 1);
});
test('another account cannot list or rename the original account profile', async () => {
  const h = harness(),
    p = await h.service.create('Private');
  h.switchTo('account-b');
  assert.deepEqual(await h.service.list(), []);
  await assert.rejects(h.service.rename(p.id, 'Changed'), /not available/);
  assert.equal(h.rows.get(p.id).display_name, 'Private');
});
test('missing profiles and blank profile IDs are readable failures', async () => {
  const h = harness();
  await assert.rejects(h.service.rename('missing', 'Name'), /not available/);
  const count = h.calls.length;
  await assert.rejects(h.service.rename(' ', 'Name'), /Choose/);
  assert.equal(h.calls.length, count);
});
test('signed-out requests cannot reach the repository', async () => {
  const h = harness();
  h.switchTo('');
  for (const request of [
    () => h.service.list(),
    () => h.service.create('Name'),
    () => h.service.rename('id', 'Name'),
  ])
    await assert.rejects(request(), /sign in/);
  assert.deepEqual(h.calls, []);
});
for (const operation of ['list', 'create', 'rename']) {
  test(`${operation} propagates repository failure without fabricated success`, async () => {
    const h = harness();
    h.repository[operation] = async () => {
      throw Error('offline');
    };
    const service = createDriverProfileService(h.repository, async () => 'account-a');
    await assert.rejects(
      operation === 'list'
        ? service.list()
        : operation === 'create'
          ? service.create('Name')
          : service.rename('id', 'Name'),
      /offline/,
    );
  });
  test(`${operation} does not return a previous account's result after switching accounts`, async () => {
    const h = harness();
    h.repository[operation] = async () => {
      h.switchTo('account-b');
      const p = { id: 'id', account_id: 'account-a', display_name: 'Name' };
      return operation === 'list' ? [p] : p;
    };
    await assert.rejects(
      operation === 'list'
        ? h.service.list()
        : operation === 'create'
          ? h.service.create('Name')
          : h.service.rename('id', 'Name'),
      /account changed/,
    );
  });
}
test('unexpected foreign records are rejected even if a repository returns them', async () => {
  const repository = {
    async list() {
      return [{ id: 'foreign', account_id: 'other', display_name: 'Name' }];
    },
  };
  await assert.rejects(
    createDriverProfileService(repository, async () => 'account-a').list(),
    /not available/,
  );
});
test('name normalization does not collapse meaningful internal spacing', () => {
  assert.equal(validateDriverDisplayName('  Mary  Jane  '), 'Mary  Jane');
});
