import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentDriverProfile } from '@/lib/auth';
import { listPendingTrips } from '@/storage/cloud-trips';
import { supabase } from '@/lib/supabase';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/lib/auth', () => ({ getCurrentDriverProfile: jest.fn() }));
jest.mock('@/storage/cloud-trips', () => ({ listPendingTrips: jest.fn() }));
jest.mock('@/lib/trip-recorder', () => ({ isProfileRecording: jest.fn(() => false) }));
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn() }, from: jest.fn() },
}));
const query = { delete: jest.fn(), eq: jest.fn(), select: jest.fn(), maybeSingle: jest.fn() };
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(getCurrentDriverProfile)
    .mockResolvedValue({ id: 'selected', account_id: 'owner', display_name: 'Ivan' });
  jest.mocked(listPendingTrips).mockResolvedValue([]);
  jest.mocked(AsyncStorage.getItem).mockResolvedValue(null);
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { user: { id: 'owner' } } },
    error: null,
  });
  for (const method of ['delete', 'eq', 'select'] as const) query[method].mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: { id: 'other' }, error: null });
  (supabase.from as jest.Mock).mockReturnValue(query);
});

test('deletion scopes both profile identity and authenticated owner', async () => {
  await cloudDriverProfiles.delete('other');
  expect(supabase.from).toHaveBeenCalledWith('driver_profiles');
  expect(query.eq.mock.calls).toEqual([
    ['id', 'other'],
    ['account_id', 'owner'],
  ]);
});
test('selected drivers cannot be deleted', async () => {
  await expect(cloudDriverProfiles.delete('selected')).rejects.toThrow('Select another driver');
  expect(supabase.from).not.toHaveBeenCalled();
});
test('saved trip references keep the profile intact and give a useful error', async () => {
  query.maybeSingle.mockResolvedValue({ data: null, error: { code: '23503' } });
  await expect(cloudDriverProfiles.delete('other')).rejects.toThrow("driver's saved trips");
});
test('unfinished local recordings block deletion before any request', async () => {
  jest
    .mocked(AsyncStorage.getItem)
    .mockResolvedValue(JSON.stringify({ endedAt: null, status: 'interrupted' }));
  await expect(cloudDriverProfiles.delete('other')).rejects.toThrow('pending trips');
  expect(supabase.from).not.toHaveBeenCalled();
});
test('an account change prevents the deletion request', async () => {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { user: { id: 'other-owner' } } },
    error: null,
  });
  await expect(cloudDriverProfiles.delete('other')).rejects.toThrow('account changed');
  expect(supabase.from).not.toHaveBeenCalled();
});
