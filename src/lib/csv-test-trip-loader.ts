import { createCsvTestTrip, CSV_TEST_TRIP } from '../fixtures/csv-test-trip.ts';
import { DeletedTripError } from './pending-trip-store.ts';
import type { Trip } from '../types/trip';

export interface CsvImportProfile {
  id: string;
  accountId: string;
}
type Dependencies = {
  profile(): Promise<CsvImportProfile>;
  storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<unknown>;
  };
  uuid(): string;
  saveTrip(trip: Trip, expectedOwnerId: string): Promise<void>;
};
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
// Serialize identity allocation across component remounts; uploads remain independent.
const identityWrites = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const next = (identityWrites.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
  identityWrites.set(key, next);
  void next
    .finally(() => {
      if (identityWrites.get(key) === next) identityWrites.delete(key);
    })
    .catch(() => undefined);
  return next;
}

export function createCsvTestTripLoader(deps: Dependencies) {
  let inFlight: Promise<Trip> | null = null;
  async function load(): Promise<Trip> {
    const profile = await deps.profile();
    if (!profile.id.trim() || !profile.accountId.trim())
      throw Error('Select an owned driver profile before importing.');
    const key = `roadmetrics:csv-fixture:v1:${encodeURIComponent(profile.accountId)}:${encodeURIComponent(profile.id)}:${CSV_TEST_TRIP.version}`;
    let id = await serialize(key, async () => {
      const existing = await deps.storage.getItem(key);
      if (existing !== null) {
        if (!UUID.test(existing))
          throw Error(
            'The saved CSV test-trip identity is invalid. It was retained to avoid creating a duplicate.',
          );
        return existing;
      }
      const next = deps.uuid();
      if (!UUID.test(next)) throw Error('A valid CSV test-trip identity could not be created.');
      await deps.storage.setItem(key, next); // Persist BEFORE a potentially acknowledged upload.
      return next;
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await deps.profile();
      if (current.id !== profile.id || current.accountId !== profile.accountId) {
        throw Error('The account or selected driver changed. Import again for the current driver.');
      }
      const trip = createCsvTestTrip({ id, driverProfileId: profile.id });
      try {
        await deps.saveTrip(trip, profile.accountId);
        return trip;
      } catch (error) {
        if (!(error instanceof DeletedTripError) || attempt !== 0) throw error;
        const deletedId = id;
        // Only a confirmed deletion gets a new identity. Ordinary retries stay idempotent.
        id = await serialize(key, async () => {
          const existing = await deps.storage.getItem(key);
          if (existing !== null && existing !== deletedId) {
            if (!UUID.test(existing)) throw Error('The saved CSV test-trip identity is invalid.');
            return existing;
          }
          const next = deps.uuid();
          if (!UUID.test(next) || next === deletedId)
            throw Error('A new CSV test-trip identity could not be created.');
          await deps.storage.setItem(key, next);
          return next;
        });
      }
    }
    throw Error('The CSV test trip could not be saved.');
  }
  return {
    load(): Promise<Trip> {
      if (inFlight) return inFlight;
      const current = load();
      inFlight = current;
      void current
        .finally(() => {
          if (inFlight === current) inFlight = null;
        })
        .catch(() => undefined);
      return current;
    },
  };
}
