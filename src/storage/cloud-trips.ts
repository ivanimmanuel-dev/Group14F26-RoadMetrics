import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { createPendingTripStore } from '@/lib/pending-trip-store';
import { cloudTrips as remoteTrips } from './cloud-trip-api';
import type { Trip } from '@/types/trip';

const listeners = new Set<() => void>();
function notify() { for (const listener of listeners) listener(); }

async function ownerId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Please sign in first.');
  return data.session.user.id;
}

const pending = createPendingTripStore(AsyncStorage, async (owner, trip) => {
  if (await ownerId() !== owner) {
    throw new Error('Sign in to the account that owns this pending trip.');
  }
  await remoteTrips.saveTrip(trip);
});

export const cloudTrips = {
  ...remoteTrips,
  async saveTrip(trip: Trip): Promise<void> {
    try { await pending.save(await ownerId(), trip); }
    finally { notify(); }
  },
};

export async function listPendingTrips() {
  return pending.list(await ownerId());
}
export async function retryPendingTrips() {
  try { return await pending.retry(await ownerId()); }
  finally { notify(); }
}
export function subscribePending(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
