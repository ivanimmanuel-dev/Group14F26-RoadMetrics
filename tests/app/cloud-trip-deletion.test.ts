import { DeletedTripError } from '@/lib/pending-trip-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { cloudTrips, listPendingTrips, retryPendingTrips } from '@/storage/cloud-trips';
import { cloudTrips as remoteTrips } from '@/storage/cloud-trip-api';
import type { Trip } from '@/types/trip';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  getAllKeys: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: jest.fn() } } }));
jest.mock('@/storage/cloud-trip-api', () => ({
  cloudTrips: { saveTrip: jest.fn(), deleteTrip: jest.fn(), getTrip: jest.fn() },
}));
jest.mock('@/storage/cloud-trip-analysis', () => ({
  cloudTripAnalysis: { replaceAnalysis: jest.fn() },
}));
const disk = new Map<string, string>();
const trip: Trip = {
  id: 'trip',
  driverProfileId: 'driver',
  startedAt: '2026-11-18T12:00:00Z',
  endedAt: '2026-11-18T12:01:00Z',
  source: 'gps',
  status: 'saved',
  samples: [],
};
beforeEach(() => {
  jest.resetAllMocks();
  disk.clear();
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
  jest.mocked(remoteTrips.saveTrip).mockRejectedValue(Error('offline'));
  jest.mocked(remoteTrips.deleteTrip).mockResolvedValue(undefined);
  jest.mocked(remoteTrips.getTrip).mockRejectedValue(Error('analysis outside this test'));
});
test('a denied or failed server deletion leaves drafts and checkpoints intact', async () => {
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('offline');
  disk.set('roadmetrics:active:v1:owner:driver', JSON.stringify(trip));
  const before = [...disk];
  jest.mocked(remoteTrips.deleteTrip).mockRejectedValue(Error('denied'));
  await expect(cloudTrips.deleteTrip('driver', 'trip', 'owner')).rejects.toThrow('denied');
  expect([...disk]).toEqual(before);
});
test('confirmed deletion cleans its draft/checkpoint, keeps other trips and prevents stale retry', async () => {
  for (const value of [trip, { ...trip, id: 'other' }])
    await expect(cloudTrips.saveTrip(value)).rejects.toThrow('offline');
  disk.set('roadmetrics:active:v1:owner:driver', JSON.stringify(trip));
  await cloudTrips.deleteTrip('driver', 'trip', 'owner');
  expect(remoteTrips.deleteTrip).toHaveBeenCalledWith('driver', 'trip');
  expect((await listPendingTrips()).map((value) => value.id)).toEqual(['other']);
  expect(disk.has('roadmetrics:active:v1:owner:driver')).toBe(false);
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('deleted');
  jest.mocked(remoteTrips.saveTrip).mockResolvedValue(undefined);
  await retryPendingTrips();
  expect(jest.mocked(remoteTrips.saveTrip).mock.calls.at(-1)?.[0].id).toBe('other');
});
test('an account mismatch prevents the server operation', async () => {
  await expect(cloudTrips.deleteTrip('driver', 'trip', 'another-owner')).rejects.toThrow(
    'account that owns',
  );
  expect(remoteTrips.deleteTrip).not.toHaveBeenCalled();
  expect(disk.size).toBe(0);
});
test('confirmed remote deletion with failed local cleanup can retry without clearing unrelated data', async () => {
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('offline');
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(Error('disk full'));
  await expect(cloudTrips.deleteTrip('driver', 'trip', 'owner')).rejects.toThrow('disk full');
  expect((await listPendingTrips()).length).toBe(1);
  await cloudTrips.deleteTrip('driver', 'trip', 'owner');
  expect(await listPendingTrips()).toEqual([]);
  expect(remoteTrips.deleteTrip).toHaveBeenCalledTimes(2);
});

test('another device deletion permanently removes only the matching draft and checkpoint on retry', async () => {
  for (const value of [trip, { ...trip, id: 'other' }])
    await expect(cloudTrips.saveTrip(value)).rejects.toThrow('offline');
  disk.set('roadmetrics:active:v1:owner:driver', JSON.stringify(trip));
  disk.set(
    'roadmetrics:pending:v1:other-account:trip',
    JSON.stringify({ ownerId: 'other-account', trip }),
  );
  jest.mocked(remoteTrips.saveTrip).mockImplementation(async (value) => {
    if (value.id === 'trip') throw new DeletedTripError();
    throw Error('offline');
  });
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 1, deletedIds: ['trip'] });
  expect((await listPendingTrips()).map((value) => value.id)).toEqual(['other']);
  expect(disk.has('roadmetrics:active:v1:owner:driver')).toBe(false);
  expect(disk.has('roadmetrics:pending:v1:other-account:trip')).toBe(true);
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('deleted');
  expect(remoteTrips.deleteTrip).not.toHaveBeenCalled();
});

test('permanent rejection keeps a newer recording checkpoint and transient errors retain drafts', async () => {
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('offline');
  const newer = JSON.stringify({ ...trip, id: 'new-recording', endedAt: null });
  disk.set('roadmetrics:active:v1:owner:driver', newer);
  jest.mocked(remoteTrips.saveTrip).mockRejectedValue(new DeletedTripError());
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 0, deletedIds: ['trip'] });
  expect(disk.get('roadmetrics:active:v1:owner:driver')).toBe(newer);
  expect(await listPendingTrips()).toEqual([]);
});

test('checkpoint cleanup failure retains the rejected draft for retry', async () => {
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('offline');
  disk.set('roadmetrics:active:v1:owner:driver', JSON.stringify(trip));
  jest.mocked(remoteTrips.saveTrip).mockRejectedValue(new DeletedTripError());
  jest.mocked(AsyncStorage.removeItem).mockRejectedValueOnce(Error('disk unavailable'));
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 1 });
  expect((await listPendingTrips()).length).toBe(1);
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 0, deletedIds: ['trip'] });
  expect(await listPendingTrips()).toEqual([]);
});

test('retry finishes cleanup when a deletion marker persisted but removing its draft failed', async () => {
  await expect(cloudTrips.saveTrip(trip)).rejects.toThrow('offline');
  jest.mocked(remoteTrips.saveTrip).mockRejectedValue(new DeletedTripError());
  jest.mocked(AsyncStorage.removeItem).mockRejectedValueOnce(Error('disk unavailable'));
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 1 });
  expect((await listPendingTrips()).length).toBe(1);
  jest.mocked(remoteTrips.saveTrip).mockClear();
  expect(await retryPendingTrips()).toEqual({ saved: 0, failed: 0, deletedIds: ['trip'] });
  expect(await listPendingTrips()).toEqual([]);
  expect(remoteTrips.saveTrip).not.toHaveBeenCalled();
});
