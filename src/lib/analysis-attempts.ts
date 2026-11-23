export type AttemptStatus = 'pending' | 'complete' | 'insufficient-data' | 'failed';
export type FailureCategory =
  'connection' | 'access' | 'load-failed' | 'calculation-failed' | 'save-failed';
export interface AnalysisAttempt {
  id: string;
  tripId: string;
  driverProfileId: string;
  startedAt: string;
  status: AttemptStatus;
  failureCategory: FailureCategory | null;
}
interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
  getAllKeys(): Promise<readonly string[]>;
}
export function createAnalysisAttemptReports(deps: {
  storage: Storage;
  currentOwner(): Promise<string>;
  uuid(): string;
  now?(): number;
  report(owner: string, attempt: AnalysisAttempt): Promise<boolean>;
}) {
  let disk: Promise<unknown> = Promise.resolve();
  const flushing = new Map<string, Promise<void>>();
  const changed = new Set<string>();
  const prefix = (owner: string) => `roadmetrics:analysis-report:v1:${encodeURIComponent(owner)}:`;
  const key = (owner: string, id: string) => prefix(owner) + encodeURIComponent(id);
  function run<T>(work: () => Promise<T>) {
    const next = disk.then(work, work);
    disk = next.catch(() => undefined);
    return next;
  }
  async function send(owner: string, itemKey: string, raw: string) {
    if ((await deps.currentOwner()) !== owner) return;
    const attempt = JSON.parse(raw) as AnalysisAttempt;
    await deps.report(owner, attempt); // false means the owned trip no longer exists.
    await run(async () => {
      if ((await deps.storage.getItem(itemKey)) === raw) await deps.storage.removeItem(itemKey);
    });
  }
  function flush(owner: string) {
    const existing = flushing.get(owner);
    if (existing) return existing;
    const next = Promise.resolve().then(async () => {
      do {
        changed.delete(owner);
        const records = await run(async () => {
          const keys = (await deps.storage.getAllKeys()).filter((value) =>
            value.startsWith(prefix(owner)),
          );
          return Promise.all(
            keys.map(async (itemKey) => [itemKey, await deps.storage.getItem(itemKey)] as const),
          );
        });
        for (const [itemKey, raw] of records) {
          if (!raw) continue;
          try {
            await send(owner, itemKey, raw);
          } catch {
            /* Keep the report for reconnection. */
          }
        }
      } while (changed.has(owner));
    });
    flushing.set(owner, next);
    void next
      .finally(() => {
        if (flushing.get(owner) === next) flushing.delete(owner);
      })
      .catch(() => undefined);
    return next;
  }
  async function persist(owner: string, attempt: AnalysisAttempt) {
    await run(() => deps.storage.setItem(key(owner, attempt.id), JSON.stringify(attempt)));
    changed.add(owner);
    // A report failure leaves the saved analysis unchanged.
    void flush(owner).catch(() => undefined);
  }
  return {
    flush,
    async begin(driverProfileId: string, tripId: string) {
      const owner = await deps.currentOwner();
      if (!owner) throw Error('A signed-in account is required.');
      const started = await run(async () => {
        const clockKey = `roadmetrics:analysis-clock:v1:${encodeURIComponent(owner)}`;
        const previous = Number(await deps.storage.getItem(clockKey)) || 0;
        const next = Math.max((deps.now ?? Date.now)(), previous + 1);
        await deps.storage.setItem(clockKey, String(next));
        return next;
      });
      const attempt: AnalysisAttempt = {
        id: deps.uuid(),
        driverProfileId,
        tripId,
        startedAt: new Date(started).toISOString(),
        status: 'pending',
        failureCategory: null,
      };
      await persist(owner, attempt);
      return {
        async finish(
          status: Exclude<AttemptStatus, 'pending'>,
          failureCategory: FailureCategory | null = null,
        ) {
          await persist(owner, { ...attempt, status, failureCategory });
        },
      };
    },
  };
}
