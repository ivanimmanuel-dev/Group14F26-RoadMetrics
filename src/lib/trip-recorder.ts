import { DeletedTripError } from './pending-trip-store.ts';
import type { Trip, TripSample } from '../types/trip';
import { validateTripQuality } from './trip-quality.ts';

type Profile = { id: string; account_id: string; display_name: string };
type Position = {
  timestamp: number;
  coords: { latitude: number; longitude: number; speed: number | null };
};
type Subscription = { remove(): void };
type Dependencies = {
  profile(): Promise<Profile>;
  permission(): Promise<boolean>;
  watch(
    read: (position: Position) => void,
    error: (message: string) => void,
  ): Promise<Subscription>;
  storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<unknown>;
    removeItem(key: string): Promise<unknown>;
  };
  save(trip: Trip, ownerId: string): Promise<void>;
  uuid(): string;
  now(): number;
};
export type RecorderState = {
  phase:
    | 'loading'
    | 'idle'
    | 'starting'
    | 'recording'
    | 'interrupted'
    | 'saving'
    | 'saved'
    | 'save-failed';
  trip: Trip | null;
  driver: string;
  message: string;
};
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
// Share the disk queue across Home remounts so an older write cannot resurrect an ended session.
const checkpointWrites = new Map<string, Promise<unknown>>();
const preparingRecorders = new Set<symbol>();
const profileLocks = new Map<
  string,
  { tripId: string | null; endedAt: string | null; phase: RecorderState['phase'] }
>();

export function setBackgroundRecordingLock(
  ownerId: string,
  profileId: string,
  trip: Pick<Trip, 'id' | 'endedAt' | 'status'> | null,
) {
  const key = `${ownerId}:${profileId}`;
  if (trip) profileLocks.set(key, { tripId: trip.id, endedAt: trip.endedAt, phase: trip.status });
  else profileLocks.delete(key);
}

export function isProfileRecording(ownerId: string, profileId: string) {
  return preparingRecorders.size > 0 || profileLocks.has(`${ownerId}:${profileId}`);
}

export async function clearSavedRecordingCheckpoint(
  storage: Dependencies['storage'],
  ownerId: string,
  trip: Trip,
) {
  const itemKey = `roadmetrics:active:v1:${ownerId}:${trip.driverProfileId}`;
  const next = (checkpointWrites.get(itemKey) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const raw = await storage.getItem(itemKey);
      if (raw) {
        const current = JSON.parse(raw) as Trip;
        if (
          current.id !== trip.id ||
          current.driverProfileId !== trip.driverProfileId ||
          current.endedAt === null ||
          current.endedAt !== trip.endedAt
        )
          return;
        await storage.removeItem(itemKey);
      }
      // A Trips retry can finish after Home was disposed. Release only the lock
      // belonging to this completed snapshot, never a newer/active recording.
      const lockKey = `${ownerId}:${trip.driverProfileId}`;
      const lock = profileLocks.get(lockKey);
      if (
        lock?.tripId === trip.id &&
        lock.endedAt !== null &&
        lock.endedAt === trip.endedAt &&
        ['saving', 'save-failed'].includes(lock.phase)
      ) {
        profileLocks.delete(lockKey);
      }
    });
  checkpointWrites.set(itemKey, next);
  try {
    await next;
  } finally {
    if (checkpointWrites.get(itemKey) === next) checkpointWrites.delete(itemKey);
  }
}

export async function clearDeletedRecordingCheckpoint(
  storage: Dependencies['storage'],
  ownerId: string,
  driverProfileId: string,
  tripId: string,
) {
  const itemKey = `roadmetrics:active:v1:${ownerId}:${driverProfileId}`;
  const next = (checkpointWrites.get(itemKey) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const raw = await storage.getItem(itemKey);
      if (raw) {
        const current = JSON.parse(raw) as Trip;
        if (
          current.id !== tripId ||
          current.driverProfileId !== driverProfileId ||
          current.endedAt === null
        )
          return;
        await storage.removeItem(itemKey);
      }
      const lockKey = `${ownerId}:${driverProfileId}`,
        lock = profileLocks.get(lockKey);
      if (
        lock?.tripId === tripId &&
        lock.endedAt !== null &&
        ['saving', 'save-failed'].includes(lock.phase)
      ) {
        profileLocks.delete(lockKey);
      }
    });
  checkpointWrites.set(itemKey, next);
  try {
    await next;
  } finally {
    if (checkpointWrites.get(itemKey) === next) checkpointWrites.delete(itemKey);
  }
}

/** One controller per mounted Home. A generation invalidates every late async callback. */
export function createTripRecorder(deps: Dependencies) {
  const recorderToken = Symbol();
  preparingRecorders.add(recorderToken);
  let state: RecorderState = { phase: 'loading', trip: null, driver: '', message: '' };
  let profile: Profile | null = null;
  let subscription: Subscription | null = null;
  let generation = 0,
    disposed = false;
  let disk: Promise<unknown> = Promise.resolve();
  let ending: Promise<Trip | null> | null = null;
  const listeners = new Set<() => void>();
  const iso = () => new Date(deps.now()).toISOString();
  const key = () => `roadmetrics:active:v1:${profile!.account_id}:${profile!.id}`;
  function emit(update: Partial<RecorderState>) {
    state = { ...state, ...update };
    if (profile) {
      preparingRecorders.delete(recorderToken);
      const lockKey = `${profile.account_id}:${profile.id}`;
      if (
        ['loading', 'starting', 'saving', 'save-failed'].includes(state.phase) ||
        (!!state.trip && state.trip.endedAt === null)
      ) {
        profileLocks.set(lockKey, {
          tripId: state.trip?.id ?? null,
          endedAt: state.trip?.endedAt ?? null,
          phase: state.phase,
        });
      } else profileLocks.delete(lockKey);
    }
    if (!disposed) for (const listener of listeners) listener();
  }
  function stop() {
    const current = subscription;
    subscription = null;
    current?.remove();
  }
  function write(trip: Trip | null) {
    const itemKey = key(),
      raw = trip ? JSON.stringify(trip) : null;
    const next = (checkpointWrites.get(itemKey) ?? disk)
      .catch(() => undefined)
      .then(() =>
        raw === null ? deps.storage.removeItem(itemKey) : deps.storage.setItem(itemKey, raw),
      );
    disk = next;
    checkpointWrites.set(itemKey, next);
    void next
      .finally(() => {
        if (checkpointWrites.get(itemKey) === next) checkpointWrites.delete(itemKey);
      })
      .catch(() => undefined);
    return next;
  }
  function checkpoint() {
    if (!profile || !state.trip) return;
    const checkpointTrip = state.trip;
    void write(checkpointTrip).catch((error) => {
      if (!disposed && state.trip?.id === checkpointTrip.id) {
        generation++;
        stop();
        const trip = state.trip;
        if (trip && !trip.endedAt) {
          const markers = trip.interruptions ?? [];
          emit({
            phase: 'interrupted',
            trip: {
              ...trip,
              status: 'interrupted',
              interruptions: markers.some((marker) => marker.endedAt === null)
                ? markers
                : [...markers, { startedAt: iso(), endedAt: null, reason: 'Checkpoint failed' }],
            },
            message: `Checkpoint failed. End this trip to retry saving. ${errorText(error)}`,
          });
        }
      }
    });
  }
  function interrupt(reason: string) {
    generation++;
    stop();
    if (state.trip && !state.trip.endedAt) {
      const markers = state.trip.interruptions ?? [];
      const interruptions = markers.some((marker) => marker.endedAt === null)
        ? markers
        : [...markers, { startedAt: iso(), endedAt: null, reason }];
      emit({
        phase: 'interrupted',
        trip: { ...state.trip, status: 'interrupted', interruptions },
        message: reason,
      });
      checkpoint();
    } else if (state.phase === 'starting') emit({ phase: 'idle', message: reason });
  }
  async function initialize() {
    const token = generation;
    try {
      const current = await deps.profile();
      if (disposed || token !== generation) return;
      profile = current;
      await checkpointWrites.get(key())?.catch(() => undefined);
      const raw = await deps.storage.getItem(key());
      if (disposed || token !== generation) return;
      if (!raw) {
        emit({ phase: 'idle', driver: current.display_name });
        return;
      }
      const trip = JSON.parse(raw) as Trip;
      if (
        !trip ||
        trip.driverProfileId !== current.id ||
        typeof trip.id !== 'string' ||
        !trip.id ||
        !Array.isArray(trip.samples) ||
        !trip.samples.every(
          (sample, index) =>
            sample &&
            sample.sequence === index &&
            typeof sample.observedAt === 'string' &&
            Array.isArray(sample.qualityFlags) &&
            sample.qualityFlags.every((flag: unknown) => typeof flag === 'string') &&
            (sample.speedUnit === 'm/s' || sample.speedUnit === 'km/h') &&
            ['latitude', 'longitude', 'speed'].every((field) => {
              const value = sample[field as 'latitude' | 'longitude' | 'speed'];
              return value === null || (typeof value === 'number' && Number.isFinite(value));
            }),
        ) ||
        (trip.interruptions !== undefined &&
          (!Array.isArray(trip.interruptions) ||
            !trip.interruptions.every(
              (marker) =>
                marker &&
                Number.isFinite(Date.parse(marker.startedAt)) &&
                (marker.endedAt === null || Number.isFinite(Date.parse(marker.endedAt))) &&
                typeof marker.reason === 'string',
            ))) ||
        (trip.endedAt !== null && !Number.isFinite(Date.parse(trip.endedAt))) ||
        !trip.startedAt ||
        !Number.isFinite(Date.parse(trip.startedAt))
      ) {
        throw Error('The active trip checkpoint is invalid. It has been retained on this device.');
      }
      emit({
        trip,
        driver: current.display_name,
        phase: trip.endedAt ? 'save-failed' : 'interrupted',
        message:
          'Recovered the latest checkpoint. No locations were recorded while the app was closed.',
      });
      if (!trip.endedAt) {
        // The unknown period begins at the last durable observation (or trip start).
        const markers = trip.interruptions ?? [];
        emit({
          trip: {
            ...trip,
            status: 'interrupted',
            interruptions: markers.some((m) => m.endedAt === null)
              ? markers
              : [
                  ...markers,
                  {
                    startedAt: trip.samples.at(-1)?.observedAt ?? trip.startedAt,
                    endedAt: null,
                    reason: 'App or recording interrupted',
                  },
                ],
          },
        });
        await write(state.trip);
      }
    } catch (error) {
      if (!disposed) emit({ phase: 'loading', message: errorText(error) });
    }
  }
  async function start() {
    if (disposed || !profile || !['idle', 'saved', 'interrupted'].includes(state.phase)) return;
    // Synchronous guard, before profile, permission or watcher awaits.
    const token = ++generation;
    const previous = state.trip && !state.trip.endedAt ? state.trip : null;
    emit({ phase: 'starting', message: '' });
    try {
      const current = await deps.profile();
      if (disposed || token !== generation) return;
      if (current.id !== profile.id || current.account_id !== profile.account_id)
        throw Error('The selected driver changed. Reopen Home.');
      if (!(await deps.permission()))
        throw Error(
          'Location permission is required to record a trip. You can retry after allowing access.',
        );
      if (disposed || token !== generation) return;
      const candidate: Trip = previous
        ? {
            ...previous,
            status: 'recording',
            interruptions: previous.interruptions?.map((marker) =>
              marker.endedAt === null ? { ...marker, endedAt: iso() } : marker,
            ),
          }
        : {
            id: deps.uuid(),
            driverProfileId: current.id,
            startedAt: iso(),
            endedAt: null,
            source: 'gps',
            status: 'recording',
            samples: [],
            interruptions: [],
          };
      const watcher = await deps.watch(
        (position) => {
          if (disposed || token !== generation || !['starting', 'recording'].includes(state.phase))
            return;
          const target = state.phase === 'starting' ? candidate : state.trip;
          if (!target || target.endedAt) return;
          const finite = (value: number | null) =>
            value !== null && Number.isFinite(value) ? value : null;
          const validTime =
            Number.isFinite(position.timestamp) &&
            Number.isFinite(new Date(position.timestamp).getTime());
          const sample: TripSample = {
            sequence: target.samples.length,
            observedAt: validTime ? new Date(position.timestamp).toISOString() : iso(),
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
          if (state.phase === 'starting') {
            candidate.samples = [...candidate.samples, sample];
          } else {
            emit({ trip: { ...target, samples: [...target.samples, sample] } });
            checkpoint();
          }
        },
        (message) => {
          if (!disposed && token === generation)
            interrupt(`Location collection interrupted: ${message}`);
        },
      );
      if (disposed || token !== generation) {
        watcher.remove();
        return;
      }
      subscription = watcher;
      emit({ trip: candidate, phase: 'recording' });
      try {
        await write(candidate);
      } catch (error) {
        interrupt(`Checkpoint failed. Readings are retained in memory. ${errorText(error)}`);
      }
    } catch (error) {
      if (disposed || token !== generation) return;
      generation++;
      stop();
      emit({ trip: previous, phase: previous ? 'interrupted' : 'idle', message: errorText(error) });
      if (profile) {
        try {
          await write(previous);
        } catch {
          emit({ message: `${errorText(error)} The checkpoint could not be written.` });
        }
      }
    }
  }
  function end(): Promise<Trip | null> {
    if (ending) return ending;
    if (disposed || !state.trip || state.phase === 'starting') return Promise.resolve(null);
    if (state.phase === 'saved') return Promise.resolve(state.trip);
    generation++;
    stop(); // Disable callback delivery BEFORE taking the final timestamp.
    const endedAt = state.trip.endedAt ?? iso();
    const completed: Trip = {
      ...state.trip,
      endedAt,
      status: 'saving',
      interruptions: state.trip.interruptions?.map((marker) =>
        marker.endedAt === null ? { ...marker, endedAt } : marker,
      ),
    };
    completed.samples = validateTripQuality(completed).samples;
    emit({ trip: completed, phase: 'saving', message: 'Saving trip...' });
    ending = (async () => {
      try {
        await write(completed); // Survives termination before the pending-save service takes over.
        const current = await deps.profile();
        if (!profile || current.id !== profile.id || current.account_id !== profile.account_id)
          throw Error('Sign in to the account that owns this trip.');
        await deps.save({ ...completed, status: 'saved' }, profile.account_id);
        await write(null);
        const saved: Trip = { ...completed, status: 'saved' };
        emit({ trip: saved, phase: 'saved', message: 'Trip saved. Open Trips to review it.' });
        return saved;
      } catch (error) {
        if (error instanceof DeletedTripError && profile) {
          try {
            await clearDeletedRecordingCheckpoint(
              deps.storage,
              profile.account_id,
              completed.driverProfileId,
              completed.id,
            );
            if (!disposed)
              emit({
                trip: null,
                phase: 'idle',
                message: 'This trip was deleted. You can start a new recording.',
              });
            return null;
          } catch (cleanupError) {
            // Keep an in-memory retry, but never recreate a deleted checkpoint.
            if (!disposed)
              emit({
                trip: { ...completed, status: 'save-failed' },
                phase: 'save-failed',
                message: `This trip was deleted. Retry to finish device cleanup. ${errorText(cleanupError)}`,
              });
            return null;
          }
        }
        const failed: Trip = { ...completed, status: 'save-failed' };
        emit({
          trip: failed,
          phase: 'save-failed',
          message: `Save failed. Retry uses the same trip. ${errorText(error)}`,
        });
        try {
          await write(failed);
        } catch {
          emit({ message: `${state.message} Device storage also failed; keep this screen open.` });
        }
        return failed;
      } finally {
        ending = null;
      }
    })();
    return ending;
  }
  async function confirmSaved(tripIds: readonly string[]) {
    const trip = state.trip,
      owner = profile,
      token = generation;
    if (
      disposed ||
      !owner ||
      state.phase !== 'save-failed' ||
      !trip?.endedAt ||
      !tripIds.includes(trip.id)
    )
      return;
    const current = await deps.profile();
    if (
      disposed ||
      token !== generation ||
      current.id !== owner.id ||
      current.account_id !== owner.account_id
    )
      return;
    await write(null);
    if (disposed || token !== generation) return;
    emit({
      trip: { ...trip, status: 'saved' },
      phase: 'saved',
      message: 'Trip saved. Open Trips to review it.',
    });
  }
  return {
    initialize,
    start,
    end,
    interrupt,
    confirmSaved,
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flush: () => disk,
    dispose() {
      interrupt('Recording screen closed');
      preparingRecorders.delete(recorderToken);
      disposed = true;
      listeners.clear();
    },
  };
}
