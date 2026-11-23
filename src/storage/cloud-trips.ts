import { analysisAttemptReports, retryAnalysisAttemptReports } from './cloud-analysis-attempts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { createPendingTripStore, DeletedTripError } from '@/lib/pending-trip-store';
import {
  clearDeletedRecordingCheckpoint,
  clearSavedRecordingCheckpoint,
} from '@/lib/trip-recorder';
import { cloudTrips as remoteTrips } from './cloud-trip-api';
import { cloudTripAnalysis } from './cloud-trip-analysis';
import { createSavedTripAnalysisQueue } from './saved-trip-analysis';
import type { Trip } from '@/types/trip';

const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}

async function ownerId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Please sign in first.');
  return data.session.user.id;
}

export const savedTripAnalysis = createSavedTripAnalysisQueue({
  getTrip: remoteTrips.getTrip,
  beginAttempt: analysisAttemptReports.begin,
  replaceAnalysis: cloudTripAnalysis.replaceAnalysis,
});

const pending = createPendingTripStore(AsyncStorage, async (owner, trip) => {
  if ((await ownerId()) !== owner) {
    throw new Error('Sign in to the account that owns this pending trip.');
  }
  try {
    await remoteTrips.saveTrip(trip);
  } catch (error) {
    if (error instanceof DeletedTripError) {
      // Another device deleted this trip. This response is permanent, not offline.
      // Clear the checkpoint first so a disk failure retains a retryable draft.
      await clearDeletedRecordingCheckpoint(AsyncStorage, owner, trip.driverProfileId, trip.id);
      await pending.markDeleted(owner, trip.driverProfileId, trip.id);
    }
    throw error;
  }
  void savedTripAnalysis.enqueue(trip.driverProfileId, trip.id);
  await clearSavedRecordingCheckpoint(AsyncStorage, owner, trip);
});

export const cloudTrips = {
  ...remoteTrips,
  async deleteTrip(
    driverProfileId: string,
    tripId: string,
    expectedOwnerId?: string,
  ): Promise<void> {
    try {
      const owner = await ownerId();
      if (expectedOwnerId !== undefined && owner !== expectedOwnerId) {
        throw new Error('Sign in to the account that owns this trip.');
      }
      await remoteTrips.deleteTrip(driverProfileId, tripId);
      await pending.markDeleted(owner, driverProfileId, tripId);
      await clearDeletedRecordingCheckpoint(AsyncStorage, owner, driverProfileId, tripId);
    } finally {
      notify();
    }
  },
  async saveTrip(trip: Trip, expectedOwnerId?: string): Promise<void> {
    try {
      const owner = await ownerId();
      if (expectedOwnerId !== undefined && owner !== expectedOwnerId) {
        throw new Error('Sign in to the account that owns this recording.');
      }
      await pending.save(owner, trip);
    } finally {
      notify();
    }
  },
};

export async function listPendingTrips() {
  return pending.list(await ownerId());
}
export async function retryPendingTrips() {
  try {
    const result = await pending.retry(await ownerId());
    void retryAnalysisAttemptReports().catch(() => undefined);
    return result;
  } finally {
    notify();
  }
}
export function subscribePending(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
