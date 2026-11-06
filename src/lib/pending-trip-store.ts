import type { Trip } from '../types/trip';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
  getAllKeys(): Promise<readonly string[]>;
};
type Entry = { ownerId: string; createdAt: string; trip: Trip };

export function createPendingTripStore(
  storage: Storage,
  send: (ownerId: string, trip: Trip) => Promise<void>,
) {
  let chain: Promise<unknown> = Promise.resolve();
  function run<T>(work: () => Promise<T>): Promise<T> {
    const result = chain.then(work, work);
    chain = result.catch(() => undefined);
    return result;
  }
  function prefix(ownerId: string) {
    if (!ownerId) throw new Error('A signed-in account is required.');
    return `roadmetrics:pending:v1:${encodeURIComponent(ownerId)}:`;
  }
  function key(ownerId: string, tripId: string) {
    return prefix(ownerId) + encodeURIComponent(tripId);
  }
  async function entries(ownerId: string): Promise<Entry[]> {
    const keys = (await storage.getAllKeys())
      .filter(value => value.startsWith(prefix(ownerId)));
    const results: Entry[] = [];
    for (const itemKey of keys) {
      const raw = await storage.getItem(itemKey);
      if (raw === null) continue;
      const entry = JSON.parse(raw) as Entry;
      if (!entry || entry.ownerId !== ownerId || !entry.trip
        || typeof entry.trip.id !== 'string'
        || !Array.isArray(entry.trip.samples)
        || itemKey !== key(ownerId, entry.trip.id)) {
        throw new Error('A pending trip could not be read. Its draft was retained.');
      }
      results.push(entry);
    }
    return results.sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.trip.id.localeCompare(b.trip.id));
  }
  return {
    save(ownerId: string, trip: Trip): Promise<void> {
      // Snapshot before waiting, so caller changes cannot alter a queued draft.
      const raw = JSON.stringify({ ownerId, createdAt: new Date().toISOString(), trip });
      return run(async () => {
        const entry = JSON.parse(raw) as Entry;
        const itemKey = key(ownerId, entry.trip.id);
        // Never send until the durable local write has succeeded.
        await storage.setItem(itemKey, raw);
        await send(ownerId, entry.trip);
        // Keep the draft if either the request or acknowledgement fails.
        await storage.removeItem(itemKey);
      });
    },
    list(ownerId: string): Promise<Trip[]> {
      return run(async () => (await entries(ownerId)).map(entry => entry.trip));
    },
    retry(ownerId: string): Promise<{ saved: number; failed: number }> {
      return run(async () => {
        let saved = 0;
        let failed = 0;
        for (const entry of await entries(ownerId)) {
          try {
            await send(ownerId, entry.trip);
            await storage.removeItem(key(ownerId, entry.trip.id));
            saved++;
          } catch {
            failed++;
          }
        }
        return { saved, failed };
      });
    },
  };
}
