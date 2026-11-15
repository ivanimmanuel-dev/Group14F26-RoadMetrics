import { analyzeTrip } from '../lib/driving-analysis.ts';
import type { TripAnalysis } from '../types/driving-analysis';
import type { Trip } from '../types/trip';

export interface SavedTripAnalysisStore {
  getTrip(driverProfileId: string, tripId: string): Promise<Trip>;
  replaceAnalysis(analysis: TripAnalysis): Promise<void>;
}

export type SavedTripAnalysisOutcome = TripAnalysis | { status: 'failed'; tripId: string; message: string };

export function startSavedTripAnalysis(store: SavedTripAnalysisStore, driverProfileId: string, tripId: string) {
  async function run(): Promise<SavedTripAnalysisOutcome> {
    try {
      const trip = await store.getTrip(driverProfileId, tripId);
      if (trip.id !== tripId || trip.driverProfileId !== driverProfileId || trip.status !== 'saved') {
        throw new Error('The retrieved trip does not match the selected saved trip.');
      }
      const analysis = analyzeTrip(trip);
      await store.replaceAnalysis(analysis);
      return analysis;
    } catch (error) {
      return {
        status: 'failed', tripId,
        message: error instanceof Error ? error.message : 'Trip analysis could not be saved. Try again.',
      };
    }
  }

  return { status: 'pending' as const, tripId, completion: run() };
}
