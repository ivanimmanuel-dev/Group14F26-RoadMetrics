jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/lib/auth', () => ({ getCurrentDriverProfile: jest.fn() }));
jest.mock('@/storage/cloud-trips', () => ({ listPendingTrips: jest.fn() }));
jest.mock('@/lib/trip-recorder', () => ({ isProfileRecording: jest.fn(() => false) }));
import { supabase } from '@/lib/supabase';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn() }, from: jest.fn() },
}));

const from = supabase.from as jest.Mock;
const session = supabase.auth.getSession as jest.Mock;
const profile = { id: 'profile-a', account_id: 'owner-a', display_name: 'First' };

function query(data: unknown, error: { message: string } | null = null) {
  const result = { data, error };
  const builder = {
    select: jest.fn(),
    eq: jest.fn(),
    order: jest.fn(),
    range: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    single: jest.fn(),
    maybeSingle: jest.fn(),
    upsert: jest.fn(),
  };
  for (const method of ['select', 'eq', 'order', 'insert', 'update'] as const) {
    builder[method].mockReturnValue(builder);
  }
  for (const method of ['range', 'single', 'maybeSingle', 'upsert'] as const) {
    builder[method].mockResolvedValue(result);
  }
  return builder;
}

beforeEach(() => {
  jest.resetAllMocks();
  session.mockResolvedValue({ data: { session: { user: { id: 'owner-a' } } }, error: null });
});

test('lists all pages with owner filters and stable ordering', async () => {
  const first = query(Array.from({ length: 100 }, (_, i) => ({ ...profile, id: `profile-${i}` })));
  const second = query([profile]);
  from.mockReturnValueOnce(first).mockReturnValueOnce(second);
  expect(await cloudDriverProfiles.list()).toHaveLength(101);
  expect(first.range).toHaveBeenCalledWith(0, 99);
  expect(second.range).toHaveBeenCalledWith(100, 199);
  for (const builder of [first, second]) {
    expect(builder.eq).toHaveBeenCalledWith('account_id', 'owner-a');
    expect(builder.order.mock.calls).toEqual([
      ['created_at', { ascending: true }],
      ['id', { ascending: true }],
    ]);
  }
});

test('creates a trimmed name for the session owner and returns the database ID', async () => {
  const account = query(null);
  const create = query(profile);
  from.mockReturnValueOnce(account).mockReturnValueOnce(create);
  expect(await cloudDriverProfiles.create('  First  ')).toEqual(profile);
  expect(from.mock.calls).toEqual([['accounts'], ['driver_profiles']]);
  expect(account.upsert).toHaveBeenCalledWith(
    { id: 'owner-a' },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  expect(create.insert).toHaveBeenCalledWith({ account_id: 'owner-a', display_name: 'First' });
});

test('renames only the name and filters both identity and ownership', async () => {
  const rename = query({ ...profile, display_name: 'Renamed' });
  from.mockReturnValue(rename);
  expect(await cloudDriverProfiles.rename(profile.id, ' Renamed ')).toEqual({
    ...profile,
    display_name: 'Renamed',
  });
  expect(rename.update).toHaveBeenCalledWith({ display_name: 'Renamed' });
  expect(rename.eq.mock.calls).toEqual([
    ['id', profile.id],
    ['account_id', 'owner-a'],
  ]);
});

test('a hidden or missing profile is a failure, not a successful rename', async () => {
  from.mockReturnValue(query(null));
  await expect(cloudDriverProfiles.rename('foreign-id', 'Renamed')).rejects.toThrow(
    'not available',
  );
});

test('account bootstrap failure prevents the profile insert', async () => {
  from.mockReturnValue(query(null, { message: 'Account unavailable' }));
  await expect(cloudDriverProfiles.create('First')).rejects.toThrow('Account unavailable');
  expect(from).toHaveBeenCalledTimes(1);
});

test.each(['list', 'create', 'rename'] as const)(
  '%s preserves database error messages',
  async (operation) => {
    const failed = query(null, { message: 'Permission denied' });
    if (operation === 'create') from.mockReturnValueOnce(query(null)).mockReturnValueOnce(failed);
    else from.mockReturnValue(failed);
    const request =
      operation === 'list'
        ? cloudDriverProfiles.list()
        : operation === 'create'
          ? cloudDriverProfiles.create('First')
          : cloudDriverProfiles.rename(profile.id, 'First');
    await expect(request).rejects.toThrow('Permission denied');
  },
);

test('signed-out sessions cannot issue database requests', async () => {
  session.mockResolvedValue({ data: { session: null }, error: null });
  await expect(cloudDriverProfiles.list()).rejects.toThrow('Please sign in first');
  expect(from).not.toHaveBeenCalled();
});

test('a session switch while loading rejects the previous account result', async () => {
  from.mockReturnValue(query([profile]));
  session
    .mockResolvedValueOnce({ data: { session: { user: { id: 'owner-a' } } }, error: null })
    .mockResolvedValueOnce({ data: { session: { user: { id: 'owner-b' } } }, error: null });
  await expect(cloudDriverProfiles.list()).rejects.toThrow('account changed');
});
