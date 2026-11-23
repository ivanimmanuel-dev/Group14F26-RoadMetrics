import type { AttemptStatus, FailureCategory } from '../lib/analysis-attempts';
import { analyzeTrip } from '../lib/driving-analysis.ts';
import type { TripAnalysis } from '../types/driving-analysis';
import type { Trip } from '../types/trip';

export interface SavedTripAnalysisStore {
  getTrip(driverProfileId: string, tripId: string): Promise<Trip>;
  replaceAnalysis(analysis: TripAnalysis): Promise<void>;
  beginAttempt?(
    driverProfileId: string,
    tripId: string,
  ): Promise<{
    finish(
      status: Exclude<AttemptStatus, 'pending'>,
      category?: FailureCategory | null,
    ): Promise<void>;
  }>;
}

export type SavedTripAnalysisOutcome =
  TripAnalysis | { status: 'failed'; tripId: string; message: string };

export function startSavedTripAnalysis(
  store: SavedTripAnalysisStore,
  driverProfileId: string,
  tripId: string,
) {
  async function run(): Promise<SavedTripAnalysisOutcome> {
    let report:
      Awaited<ReturnType<NonNullable<SavedTripAnalysisStore['beginAttempt']>>> | undefined;
    try {
      report = await store.beginAttempt?.(driverProfileId, tripId);
    } catch {
      /* Reporting cannot block owner analysis. */
    }
    let stage: FailureCategory = 'load-failed';
    try {
      const trip = await store.getTrip(driverProfileId, tripId);
      if (
        trip.id !== tripId ||
        trip.driverProfileId !== driverProfileId ||
        trip.status !== 'saved'
      ) {
        throw new Error('The retrieved trip does not match the selected saved trip.');
      }
      stage = 'calculation-failed';
      const analysis = analyzeTrip(trip);
      stage = 'save-failed';
      await store.replaceAnalysis(analysis);
      try {
        await report?.finish(analysis.status);
      } catch {
        /* Retain successful scores even if reporting fails. */
      }
      return analysis;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const category = /fetch|network|offline|timed out/i.test(message)
        ? 'connection'
        : /not available|not authorized|permission|sign in|account|owned by/i.test(message)
          ? 'access'
          : stage;
      try {
        await report?.finish('failed', category);
      } catch {
        /* Normal retry remains available. */
      }
      return {
        status: 'failed',
        tripId,
        message:
          error instanceof Error ? error.message : 'Trip analysis could not be saved. Try again.',
      };
    }
  }

  return { status: 'pending' as const, tripId, completion: run() };
}

export function createSavedTripAnalysisQueue(store: SavedTripAnalysisStore) {
  const pending = new Map<string, Promise<SavedTripAnalysisOutcome>>();

  function key(driverProfileId: string, tripId: string) {
    return `${driverProfileId}:${tripId}`;
  }

  function enqueue(driverProfileId: string, tripId: string) {
    const id = key(driverProfileId, tripId);
    const previous = pending.get(id) ?? Promise.resolve();
    const completion = previous.then(
      () => startSavedTripAnalysis(store, driverProfileId, tripId).completion,
    );
    pending.set(id, completion);
    void completion.finally(() => {
      if (pending.get(id) === completion) pending.delete(id);
    });
    return completion;
  }

  return {
    enqueue,
    getPending(driverProfileId: string, tripId: string) {
      return pending.get(key(driverProfileId, tripId));
    },
  };
}
