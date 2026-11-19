import { supabase } from '@/lib/supabase';
import { cloudTrips } from '@/storage/cloud-trip-api';
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
beforeEach(() => { jest.resetAllMocks(); });
test('deletion sends both trip and driver identity to the owner-checked RPC', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });
  await cloudTrips.deleteTrip('profile', 'trip');
  expect(supabase.rpc).toHaveBeenCalledWith('delete_trip', { profile_id: 'profile', trip_id: 'trip' });
});
test('RPC errors remain errors for the confirmation/retry UI', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: { message: 'Not authorized' } });
  await expect(cloudTrips.deleteTrip('profile', 'trip')).rejects.toThrow('Not authorized');
});
