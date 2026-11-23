import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentDriverProfile, selectDriverProfile, signOut } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import {
  clearSavedRecordingCheckpoint,
  createTripRecorder,
  isProfileRecording,
} from '@/lib/trip-recorder';
import { cloudTrips, retryPendingTrips } from '@/storage/cloud-trips';
import { cloudTrips as remoteTrips } from '@/storage/cloud-trip-api';
import type { Trip } from '@/types/trip';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  getAllKeys: jest.fn(),
}));
jest.mock('@/storage/cloud-trip-api', () => ({
  cloudTrips: { saveTrip: jest.fn(), getTrip: jest.fn() },
}));
jest.mock('@/storage/cloud-trip-analysis', () => ({
  cloudTripAnalysis: { replaceAnalysis: jest.fn() },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn(), signOut: jest.fn() },
    from: jest.fn(),
  },
}));
const first = { id: 'driver-first', account_id: 'owner', display_name: 'First' };
const second = { id: 'driver-second', account_id: 'owner', display_name: 'Second' };
const disk = new Map<string, string>();
beforeEach(async () => {
  jest.resetAllMocks();
  disk.clear();
  jest.mocked(supabase.auth.signOut).mockResolvedValue({ error: null });
  await signOut();
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({
    data: { session: { user: { id: 'owner' } } },
    error: null,
  });
  jest.mocked(AsyncStorage.getItem).mockImplementation(async (key) => disk.get(key) ?? null);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => {
    disk.set(key, value);
  });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => {
    disk.delete(key);
  });
  jest.mocked(AsyncStorage.getAllKeys).mockImplementation(async () => [...disk.keys()]);
  jest.mocked(remoteTrips.getTrip).mockRejectedValue(Error('Analysis outside this test'));
  (supabase.from as jest.Mock).mockImplementation(() => {
    let id: string | null = null;
    const query: Record<string, jest.Mock> = {
      select: jest.fn(() => query),
      order: jest.fn(() => query),
      eq: jest.fn((key, value) => {
        if (key === 'id') id = value;
        return query;
      }),
      upsert: jest.fn(async () => ({ error: null })),
      limit: jest.fn(async () => ({ data: [first], error: null })),
      maybeSingle: jest.fn(async () => ({ data: id === second.id ? second : first, error: null })),
    };
    return query;
  });
});

test('a selection survives a fresh profile load and rename preserves its ID', async () => {
  await getCurrentDriverProfile();
  await selectDriverProfile(second);
  expect(await getCurrentDriverProfile()).toEqual(second);
  await selectDriverProfile({ ...second, display_name: 'Renamed' });
  expect((await getCurrentDriverProfile()).id).toBe(second.id);
  await signOut();
  expect(await getCurrentDriverProfile()).toEqual(second);
});

test('another account profile cannot replace the selected profile', async () => {
  await expect(selectDriverProfile({ ...second, account_id: 'foreign' })).rejects.toThrow(
    'another account',
  );
  expect(await getCurrentDriverProfile()).toEqual(first);
});

test('device storage failure does not publish a different selected driver', async () => {
  await getCurrentDriverProfile();
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(Error('Disk full'));
  await expect(selectDriverProfile(second)).rejects.toThrow('Disk full');
  expect(await getCurrentDriverProfile()).toEqual(first);
});

test('an account change during selection cannot publish the old account profile', async () => {
  await getCurrentDriverProfile();
  const session = (owner: string) => ({ data: { session: { user: { id: owner } } }, error: null });
  (supabase.auth.getSession as jest.Mock)
    .mockResolvedValueOnce(session('owner'))
    .mockResolvedValueOnce(session('owner'))
    .mockResolvedValueOnce(session('other-owner'));
  await expect(selectDriverProfile(second)).rejects.toThrow('account changed');
  expect(await getCurrentDriverProfile()).toEqual(first);
});

test('an unfinished checkpoint prevents switching even without a mounted recorder', async () => {
  await getCurrentDriverProfile();
  disk.set(
    'roadmetrics:active:v1:owner:driver-first',
    JSON.stringify({ id: 'old-trip', endedAt: null }),
  );
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  expect(await getCurrentDriverProfile()).toEqual(first);
});

test('startup, recording and navigation interruptions stay locked until the original trip saves', async () => {
  let grant!: (value: boolean) => void;
  const permission = new Promise<boolean>((resolve) => {
    grant = resolve;
  });
  const deps = {
    profile: getCurrentDriverProfile,
    permission: () => permission,
    watch: async () => ({ remove() {} }),
    storage: AsyncStorage,
    save: jest.fn(async (_trip: Trip, _owner: string) => {}),
    uuid: () => 'recorded-trip',
    now: () => Date.parse('2026-11-15T12:00:00Z'),
  };
  const recorder = createTripRecorder(deps);
  await recorder.initialize();
  const starting = recorder.start();
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  grant(true);
  await starting;
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  recorder.dispose();
  await recorder.flush();
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  const reopened = createTripRecorder({ ...deps, permission: async () => true });
  await reopened.initialize();
  expect(reopened.getSnapshot().trip?.driverProfileId).toBe(first.id);
  await reopened.end();
  expect(deps.save.mock.calls[0][0].driverProfileId).toBe(first.id);
  await selectDriverProfile(second);
  expect(await getCurrentDriverProfile()).toEqual(second);
  reopened.dispose();
});

test('Trips retry after Home disposal releases the completed trip lock and permits switching', async () => {
  jest
    .mocked(remoteTrips.saveTrip)
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue(undefined);
  const recorder = createTripRecorder({
    profile: getCurrentDriverProfile,
    permission: async () => true,
    watch: async () => ({ remove() {} }),
    storage: AsyncStorage,
    save: cloudTrips.saveTrip,
    uuid: () => 'retry-from-trips',
    now: () => Date.parse('2026-11-15T12:00:00Z'),
  });
  await recorder.initialize();
  await recorder.start();
  await recorder.end();
  expect(recorder.getSnapshot().phase).toBe('save-failed');
  recorder.dispose();
  await recorder.flush();
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  // The actual service invoked by Trips; Home is never remounted/acknowledged.
  await retryPendingTrips();
  expect(remoteTrips.saveTrip).toHaveBeenCalledTimes(2);
  expect(await AsyncStorage.getItem('roadmetrics:active:v1:owner:driver-first')).toBeNull();
  expect(isProfileRecording(first.account_id, first.id)).toBe(false);
  await selectDriverProfile(second);
  expect(await getCurrentDriverProfile()).toEqual(second);
});

test('a late completed-trip acknowledgement cannot release a newer recording lock', async () => {
  const recorder = createTripRecorder({
    profile: getCurrentDriverProfile,
    permission: async () => true,
    watch: async () => ({ remove() {} }),
    storage: AsyncStorage,
    save: async () => {},
    uuid: () => 'new-active-trip',
    now: () => Date.parse('2026-11-15T12:00:00Z'),
  });
  await recorder.initialize();
  await recorder.start();
  await recorder.flush();
  await clearSavedRecordingCheckpoint(AsyncStorage, first.account_id, {
    ...recorder.getSnapshot().trip!,
    id: 'older-saved-trip',
    endedAt: '2026-11-15T12:00:00Z',
    status: 'saved',
  });
  expect(isProfileRecording(first.account_id, first.id)).toBe(true);
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  await recorder.end();
  recorder.dispose();
});

test('a previous save acknowledgement cannot unlock GPS startup for the next trip', async () => {
  let grant!: (value: boolean) => void;
  const permission = new Promise<boolean>((resolve) => {
    grant = resolve;
  });
  let count = 0;
  const recorder = createTripRecorder({
    profile: getCurrentDriverProfile,
    permission: jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(() => permission),
    watch: async () => ({ remove() {} }),
    storage: AsyncStorage,
    save: async () => {},
    uuid: () => `startup-trip-${++count}`,
    now: () => Date.parse('2026-11-15T12:00:00Z'),
  });
  await recorder.initialize();
  await recorder.start();
  const saved = await recorder.end();
  const starting = recorder.start();
  await clearSavedRecordingCheckpoint(AsyncStorage, first.account_id, saved!);
  expect(isProfileRecording(first.account_id, first.id)).toBe(true);
  await expect(selectDriverProfile(second)).rejects.toThrow('End and save');
  grant(true);
  await starting;
  await recorder.end();
  recorder.dispose();
});
