import type { Trip, TripSample } from '../types/trip';

export type RecordingOwner = { accountId: string; profileId: string; tripId: string };
export type GPSPosition = {
  timestamp: number;
  coords: { latitude: number; longitude: number; speed: number | null };
};
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<unknown>;
};
const pointerKey = 'roadmetrics:background-recording:v1';
export const recordingKey = (owner: Pick<RecordingOwner, 'accountId' | 'profileId'>) =>
  `roadmetrics:active:v1:${owner.accountId}:${owner.profileId}`;

/** Serializes task deliveries and UI actions against the same durable recording. */
export function createBackgroundTripStore(storage: Storage, now = Date.now) {
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  function serial<T>(action: () => Promise<T>): Promise<T> {
    const next = queue.catch(() => undefined).then(action);
    queue = next;
    return next;
  }
  async function pointer(): Promise<RecordingOwner | null> {
    const raw = await storage.getItem(pointerKey);
    if (!raw) return null;
    const value = JSON.parse(raw) as RecordingOwner;
    if (![value.accountId, value.profileId, value.tripId].every((v) => typeof v === 'string' && v))
      throw new Error('The recording identity is invalid.');
    return value;
  }
  async function read(
    owner: Pick<RecordingOwner, 'accountId' | 'profileId'>,
  ): Promise<Trip | null> {
    const raw = await storage.getItem(recordingKey(owner));
    if (!raw) return null;
    const trip = JSON.parse(raw) as Trip;
    if (
      trip.driverProfileId !== owner.profileId ||
      typeof trip.id !== 'string' ||
      !Array.isArray(trip.samples) ||
      !Number.isFinite(Date.parse(trip.startedAt ?? '')) ||
      (trip.endedAt !== null && !Number.isFinite(Date.parse(trip.endedAt)))
    )
      throw new Error('The recording checkpoint is invalid. It has been retained on this device.');
    return trip;
  }
  async function persist(owner: RecordingOwner, trip: Trip) {
    await storage.setItem(recordingKey(owner), JSON.stringify(trip));
    for (const listener of listeners) listener();
  }
  const same = (a: RecordingOwner | null, b: RecordingOwner) =>
    !!a && a.accountId === b.accountId && a.profileId === b.profileId && a.tripId === b.tripId;
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: (owner: Pick<RecordingOwner, 'accountId' | 'profileId'>) => serial(() => read(owner)),
    active: () => serial(pointer),
    begin(owner: RecordingOwner, trip: Trip) {
      return serial(async () => {
        const active = await pointer();
        if (active && !same(active, owner))
          throw new Error('End the current trip before starting another.');
        if (trip.id !== owner.tripId || trip.driverProfileId !== owner.profileId || trip.endedAt)
          throw new Error('The trip does not match this recording.');
        await persist(owner, trip);
        await storage.setItem(pointerKey, JSON.stringify(owner));
      });
    },
    append(positions: readonly GPSPosition[], expectedOwner?: RecordingOwner) {
      return serial(async () => {
        const owner = await pointer();
        if (!owner || (expectedOwner && !same(owner, expectedOwner))) return;
        const trip = await read(owner);
        if (!trip || trip.id !== owner.tripId || trip.endedAt || trip.status !== 'recording')
          return;
        const samples = [...trip.samples];
        const signature = (s: TripSample) =>
          `${s.observedAt}:${s.latitude}:${s.longitude}:${s.speed}`;
        const seen = new Set(samples.map(signature));
        for (const position of [...positions].sort((a, b) => a.timestamp - b.timestamp)) {
          const validTime =
            Number.isFinite(position.timestamp) &&
            Number.isFinite(new Date(position.timestamp).getTime());
          if (validTime && position.timestamp < Date.parse(trip.startedAt ?? '')) continue;
          const finite = (v: number | null) => (v !== null && Number.isFinite(v) ? v : null);
          const sample: TripSample = {
            sequence: samples.length,
            observedAt: new Date(validTime ? position.timestamp : now()).toISOString(),
            latitude: finite(position.coords.latitude),
            longitude: finite(position.coords.longitude),
            speed:
              position.coords.speed !== null && position.coords.speed >= 0
                ? finite(position.coords.speed)
                : null,
            speedUnit: 'm/s',
            source: 'gps',
            qualityFlags: validTime ? [] : ['invalid-time'],
          };
          if (!seen.has(signature(sample))) {
            samples.push(sample);
            seen.add(signature(sample));
          }
        }
        await persist(owner, { ...trip, samples });
      });
    },
    pause(reason: string, expectedOwner?: RecordingOwner) {
      return serial(async () => {
        const owner = await pointer();
        if (!owner || (expectedOwner && !same(owner, expectedOwner))) return false;
        await storage.removeItem(pointerKey);
        const trip = await read(owner);
        if (!trip || trip.id !== owner.tripId || trip.endedAt) return;
        await persist(owner, {
          ...trip,
          status: 'interrupted',
          interruptions: [
            ...(trip.interruptions ?? []),
            { startedAt: new Date(now()).toISOString(), endedAt: null, reason },
          ],
        });
      });
    },
    finish(owner: RecordingOwner) {
      return serial(async () => {
        const active = await pointer();
        if (active && !same(active, owner)) throw new Error('Another recording is active.');
        const trip = await read(owner);
        if (!trip || trip.id !== owner.tripId)
          throw new Error('The recording checkpoint is missing.');
        const endedAt = trip.endedAt ?? new Date(now()).toISOString();
        const completed: Trip = {
          ...trip,
          endedAt,
          status: 'saving',
          interruptions: trip.interruptions?.map((m) =>
            m.endedAt === null ? { ...m, endedAt } : m,
          ),
        };
        await persist(owner, completed);
        if (same(active, owner)) await storage.removeItem(pointerKey);
        return completed;
      });
    },
    update(owner: RecordingOwner, trip: Trip) {
      return serial(async () => {
        const current = await read(owner);
        if (current && current.id === trip.id) await persist(owner, trip);
      });
    },
    clear(owner: RecordingOwner) {
      return serial(async () => {
        const current = await read(owner);
        if (current?.id === owner.tripId && current.endedAt)
          await storage.removeItem(recordingKey(owner));
      });
    },
    flush: () => queue,
  };
}
