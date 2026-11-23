import { DeletedTripError } from '@/lib/pending-trip-store';
import type { Trip } from '@/types/trip';
import { supabase } from '@/lib/supabase';
import { cloudTrips } from '@/storage/cloud-trip-api';
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
beforeEach(() => {
  jest.resetAllMocks();
});
test('deletion sends both trip and driver identity to the owner-checked RPC', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });
  await cloudTrips.deleteTrip('profile', 'trip');
  expect(supabase.rpc).toHaveBeenCalledWith('delete_trip', {
    profile_id: 'profile',
    trip_id: 'trip',
  });
});
test('RPC errors remain errors for the confirmation/retry UI', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({
    data: null,
    error: { message: 'Not authorized' },
  });
  await expect(cloudTrips.deleteTrip('profile', 'trip')).rejects.toThrow('Not authorized');
});

test('only the specific permanent deleted-trip server response is classified as deletion', async () => {
  const error = { code: 'PT410', message: 'This trip was deleted and cannot be saved again.' };
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error });
  await expect(cloudTrips.saveTrip({ id: 'trip' } as Trip)).rejects.toBeInstanceOf(
    DeletedTripError,
  );
  for (const other of [
    { ...error, code: 'P0001' },
    { ...error, message: 'Other failure' },
    { code: '42501', message: 'denied' },
  ]) {
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: other });
    await expect(cloudTrips.saveTrip({ id: 'trip' } as Trip)).rejects.toBe(other);
  }
});
