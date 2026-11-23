import type { Trip } from '../types/trip';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
  getAllKeys(): Promise<readonly string[]>;
};
type Entry = { ownerId: string; createdAt: string; trip: Trip };
export class DeletedTripError extends Error {
  constructor() {
    super('This trip was deleted and cannot be saved again.');
    this.name = 'DeletedTripError';
  }
}

export function createPendingTripStore(
  storage: Storage,
  send: (ownerId: string, trip: Trip) => Promise<void>,
) {
  // Only local storage operations use the disk queue. Network uploads run outside it.
  let chain: Promise<unknown> = Promise.resolve();
  const uploads = new Map<string, Promise<boolean>>();
  function run<T>(work: () => Promise<T>): Promise<T> {
    const result = chain.then(work, work);
    chain = result.catch(() => undefined);
    return result;
  }
  // Serialize uploads for the same trip ID, preventing older requests overwriting newer saves.
  function upload(ownerId: string, entry: Entry, raw: string): Promise<boolean> {
    const itemKey = key(ownerId, entry.trip.id);
    const previous = uploads.get(itemKey) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        // Skip snapshots replaced or saved while waiting to upload.
        const current = await run(async () => {
          const deleted = await storage.getItem(deletedKey(ownerId, entry.trip.id));
          if (deleted) {
            if (JSON.parse(deleted).driverProfileId === entry.trip.driverProfileId) {
              const raw = await storage.getItem(itemKey);
              if (raw) {
                const current = JSON.parse(raw) as Entry;
                if (
                  current.ownerId === ownerId &&
                  current.trip?.id === entry.trip.id &&
                  current.trip.driverProfileId === entry.trip.driverProfileId
                )
                  await storage.removeItem(itemKey);
              }
              throw new DeletedTripError();
            }
            return null;
          }
          return storage.getItem(itemKey);
        });
        if (current !== raw) return false;
        await send(ownerId, entry.trip);
        await run(async () => {
          // A newer save of this ID must not be erased by an older acknowledgement.
          if ((await storage.getItem(itemKey)) === raw) await storage.removeItem(itemKey);
        });
        return true;
      });
    uploads.set(itemKey, next);
    void next
      .finally(() => {
        if (uploads.get(itemKey) === next) uploads.delete(itemKey);
      })
      .catch(() => undefined);
    return next;
  }
  function prefix(ownerId: string) {
    if (!ownerId) throw new Error('A signed-in account is required.');
    return `roadmetrics:pending:v1:${encodeURIComponent(ownerId)}:`;
  }
  function key(ownerId: string, tripId: string) {
    return prefix(ownerId) + encodeURIComponent(tripId);
  }
  function deletedKey(ownerId: string, tripId: string) {
    prefix(ownerId); // Require the same account identity used for pending entries.
    return `roadmetrics:deleted:v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(tripId)}`;
  }
  async function entries(ownerId: string): Promise<Entry[]> {
    const keys = (await storage.getAllKeys()).filter((value) => value.startsWith(prefix(ownerId)));
    const results: Entry[] = [];
    for (const itemKey of keys) {
      const raw = await storage.getItem(itemKey);
      if (raw === null) continue;
      const entry = JSON.parse(raw) as Entry;
      if (
        !entry ||
        entry.ownerId !== ownerId ||
        !entry.trip ||
        typeof entry.trip.id !== 'string' ||
        !Array.isArray(entry.trip.samples) ||
        itemKey !== key(ownerId, entry.trip.id)
      ) {
        throw new Error('A pending trip could not be read. Its draft was retained.');
      }
      results.push(entry);
    }
    return results.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.trip.id.localeCompare(b.trip.id),
    );
  }
  return {
    save(ownerId: string, trip: Trip): Promise<void> {
      // Snapshot before asynchronous work so caller mutations cannot change the draft.
      const raw = JSON.stringify({ ownerId, createdAt: new Date().toISOString(), trip });
      const entry = JSON.parse(raw) as Entry;
      const itemKey = key(ownerId, entry.trip.id);
      // Persist first, then upload WITHOUT holding the disk queue.
      return run(async () => {
        if (await storage.getItem(deletedKey(ownerId, entry.trip.id))) throw new DeletedTripError();
        await storage.setItem(itemKey, raw);
      }).then(async () => {
        await upload(ownerId, entry, raw);
      });
    },
    list(ownerId: string): Promise<Trip[]> {
      return run(async () => (await entries(ownerId)).map((entry) => entry.trip));
    },
    markDeleted(ownerId: string, driverProfileId: string, tripId: string): Promise<void> {
      return run(async () => {
        // Called only after the server confirms deletion. Retain this small
        // account-scoped marker so stale UI/drafts cannot enqueue the ID again.
        await storage.setItem(deletedKey(ownerId, tripId), JSON.stringify({ driverProfileId }));
        const itemKey = key(ownerId, tripId),
          raw = await storage.getItem(itemKey);
        if (!raw) return;
        const entry = JSON.parse(raw) as Entry;
        if (
          entry.ownerId === ownerId &&
          entry.trip?.id === tripId &&
          entry.trip.driverProfileId === driverProfileId
        ) {
          await storage.removeItem(itemKey);
        }
      });
    },
    retry(ownerId: string): Promise<{ saved: number; failed: number; deletedIds?: string[] }> {
      return run(() => entries(ownerId)).then(async (queued) => {
        let saved = 0;
        let failed = 0;
        const deletedIds: string[] = [];
        for (const entry of queued) {
          try {
            if (await upload(ownerId, entry, JSON.stringify(entry))) saved++;
          } catch (error) {
            // Permanent deletion was cleaned by the sender; it is not a failed save.
            if (error instanceof DeletedTripError) deletedIds.push(entry.trip.id);
            else failed++;
          }
        }
        return { saved, failed, ...(deletedIds.length ? { deletedIds } : {}) };
      });
    },
  };
}
