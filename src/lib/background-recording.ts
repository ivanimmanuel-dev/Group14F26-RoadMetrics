import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { randomUUID } from 'expo-crypto';
import { PermissionsAndroid, Platform } from 'react-native';
import {
  createBackgroundTripStore,
  type RecordingOwner,
  type GPSPosition,
} from './background-trip-store';
import { setBackgroundRecordingLock, type RecorderState } from './trip-recorder';
import { validateTripQuality } from './trip-quality';
import { DeletedTripError } from './pending-trip-store';
import { registerRecordingStop } from './recording-lifecycle';
import type { Trip } from '../types/trip';

export const backgroundRecordingEnabled = Platform.OS === 'android' && !isRunningInExpoGo();
const taskName = 'roadmetrics-record-trip-v1';
const store = createBackgroundTripStore(AsyncStorage);
let processRecordingTripId: string | null = null;
let lifecycleVersion = 0;
let nativeQueue: Promise<unknown> = Promise.resolve();
function nativeAction<T>(action: () => Promise<T>): Promise<T> {
  const next = nativeQueue.catch(() => undefined).then(action);
  nativeQueue = next;
  return next;
}
async function stopNative() {
  await nativeAction(async () => {
    if (await Location.hasStartedLocationUpdatesAsync(taskName))
      await Location.stopLocationUpdatesAsync(taskName);
    processRecordingTripId = null;
  });
}
export async function stopBackgroundRecording(
  reason = 'Recording stopped after signing out.',
  expectedOwner?: RecordingOwner,
) {
  if (!backgroundRecordingEnabled) return;
  await nativeAction(async () => {
    let active: RecordingOwner | null = null;
    let shouldStop = true;
    try {
      active = await store.active();
      if (
        expectedOwner &&
        (!active ||
          active.accountId !== expectedOwner.accountId ||
          active.profileId !== expectedOwner.profileId ||
          active.tripId !== expectedOwner.tripId)
      ) {
        shouldStop = false;
        return;
      }
      lifecycleVersion++;
      await store.pause(reason, expectedOwner);
    } finally {
      // Disk errors must not leave the location service running.
      if (shouldStop) {
        if (await Location.hasStartedLocationUpdatesAsync(taskName))
          await Location.stopLocationUpdatesAsync(taskName);
        processRecordingTripId = null;
        if (active) setBackgroundRecordingLock(active.accountId, active.profileId, null);
      }
    }
  });
}

if (backgroundRecordingEnabled) registerRecordingStop(stopBackgroundRecording);
if (backgroundRecordingEnabled && !TaskManager.isTaskDefined(taskName)) {
  TaskManager.defineTask<{ locations: GPSPosition[] }>(taskName, async ({ data, error }) => {
    try {
      const owner = await store.active();
      if (!owner) {
        await nativeAction(async () => {
          if (await store.active()) return;
          if (await Location.hasStartedLocationUpdatesAsync(taskName))
            await Location.stopLocationUpdatesAsync(taskName);
          processRecordingTripId = null;
        });
        return;
      }
      // Ownership was verified when Start was pressed. Delivery writes only to that
      // account's local checkpoint, so it can continue offline without refreshing auth.
      if (error) {
        await stopBackgroundRecording(`Location collection interrupted: ${error.message}`, owner);
        return;
      }
      await store.append(data?.locations ?? [], owner);
    } catch {
      // Do not keep collecting if a durable checkpoint cannot be written.
      await store.pause('Checkpoint failed. Resume to retry recording.').catch(() => undefined);
      await stopNative().catch(() => undefined);
    }
  });
}

type Profile = { id: string; account_id: string; display_name: string };
export function createBackgroundRecorder(deps: {
  profile(): Promise<Profile>;
  save(trip: Trip, ownerId: string): Promise<void>;
}) {
  let state: RecorderState = { phase: 'loading', trip: null, driver: '', message: '' };
  let profile: Profile | null = null;
  let disposed = false;
  let operation: Promise<Trip | null> | null = null;
  let initialization: Promise<void> | null = null;
  let revision = 0;
  const listeners = new Set<() => void>();
  const identity = (): RecordingOwner => {
    if (!profile || !state.trip) throw new Error('No trip is recording.');
    return { accountId: profile.account_id, profileId: profile.id, tripId: state.trip.id };
  };
  function emit(update: Partial<RecorderState>) {
    if (disposed) return;
    state = { ...state, ...update };
    if (profile)
      setBackgroundRecordingLock(
        profile.account_id,
        profile.id,
        ['loading', 'starting', 'recording', 'interrupted', 'saving', 'save-failed'].includes(
          state.phase,
        )
          ? (state.trip ?? { id: '', endedAt: null, status: 'recording' })
          : null,
      );
    for (const listener of listeners) listener();
  }
  async function verify() {
    const current = await deps.profile();
    if (!profile || current.id !== profile.id || current.account_id !== profile.account_id)
      throw new Error('The selected driver or account changed. Reopen Home.');
    return current;
  }
  async function refresh() {
    if (!profile || disposed || operation) return;
    const observedRevision = revision;
    const trip = await store.read({ accountId: profile.account_id, profileId: profile.id });
    if (disposed || operation || observedRevision !== revision) return;
    if (!trip && state.trip?.endedAt) {
      emit({ phase: 'saved', trip: { ...state.trip, status: 'saved' }, message: '' });
    } else if (trip && state.trip?.id === trip.id) {
      emit({
        trip,
        phase: trip.endedAt
          ? 'save-failed'
          : trip.status === 'recording'
            ? 'recording'
            : 'interrupted',
      });
    }
  }
  const unsubscribeStore = store.subscribe(() => {
    if (state.phase === 'recording') void refresh().catch(() => undefined);
  });
  function initialize(): Promise<void> {
    if (disposed || operation) return Promise.resolve();
    if (initialization) return initialization;
    initialization = restore().finally(() => {
      initialization = null;
    });
    return initialization;
  }
  async function restore() {
    try {
      const selected = await deps.profile();
      if (disposed) return;
      profile = selected;
      const active = await store.active();
      if (disposed) return;
      if (active && (active.accountId !== profile.account_id || active.profileId !== profile.id))
        await stopBackgroundRecording('The selected driver or account changed.');
      let trip = await store.read({ accountId: profile.account_id, profileId: profile.id });
      if (disposed) return;
      if (!trip) {
        await stopNative();
        emit({ phase: 'idle', driver: profile.display_name, trip: null, message: '' });
        return;
      }
      if (trip.endedAt) await stopNative();
      const running =
        processRecordingTripId === trip.id &&
        active?.accountId === profile.account_id &&
        active.profileId === profile.id &&
        active.tripId === trip.id &&
        (await Location.hasStartedLocationUpdatesAsync(taskName));
      if (disposed) return;
      if (!trip.endedAt && !running && trip.status === 'recording') {
        const owner = { accountId: profile.account_id, profileId: profile.id, tripId: trip.id };
        if (active?.tripId === trip.id) {
          await stopBackgroundRecording('App or recording interrupted');
          trip = (await store.read(owner)) ?? trip;
        }
        trip = {
          ...trip,
          status: 'interrupted',
          interruptions: [
            ...(trip.interruptions ?? []).filter((marker) => marker.endedAt !== null),
            {
              startedAt: trip.samples.at(-1)?.observedAt ?? trip.startedAt!,
              endedAt: null,
              reason: 'App or recording interrupted',
            },
          ],
        };
        await store.update(owner, trip);
      }
      emit({
        trip,
        driver: profile.display_name,
        phase: trip.endedAt ? 'save-failed' : running ? 'recording' : 'interrupted',
        message: running ? '' : 'App or recording interrupted',
      });
    } catch (error) {
      emit({ phase: 'loading', message: String(error instanceof Error ? error.message : error) });
    }
  }
  function start(): Promise<void> {
    if (initialization) return initialization.then(() => start());
    if (
      operation ||
      disposed ||
      !profile ||
      !['idle', 'saved', 'interrupted'].includes(state.phase)
    )
      return Promise.resolve();
    const previous = state.trip && !state.trip.endedAt ? state.trip : null;
    revision++;
    const startingVersion = lifecycleVersion;
    emit({ phase: 'starting', message: '' });
    operation = (async () => {
      try {
        await verify();
        if (!(await Location.requestForegroundPermissionsAsync()).granted)
          throw new Error(
            'Location permission is required to record a trip. You can retry after allowing access.',
          );
        if (disposed) return null;
        if (Number(Platform.Version) >= 33) {
          const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
          if (
            !(await PermissionsAndroid.check(permission)) &&
            (await PermissionsAndroid.request(permission)) !== PermissionsAndroid.RESULTS.GRANTED
          )
            throw new Error('Allow notifications in Android settings.');
        }
        await verify();
        if (disposed) return null;
        if (!(await TaskManager.isAvailableAsync()))
          throw new Error('Couldn’t start recording. Please try again.');
        if (disposed || startingVersion !== lifecycleVersion) return null;
        const at = new Date().toISOString();
        const trip: Trip = previous
          ? {
              ...previous,
              status: 'recording',
              interruptions: previous.interruptions?.map((m) =>
                m.endedAt === null ? { ...m, endedAt: at } : m,
              ),
            }
          : {
              id: randomUUID(),
              driverProfileId: profile!.id,
              startedAt: at,
              endedAt: null,
              source: 'gps',
              status: 'recording',
              samples: [],
              interruptions: [],
            };
        emit({ trip });
        await nativeAction(async () => {
          if (disposed || startingVersion !== lifecycleVersion)
            throw new Error('The selected driver or account changed. Reopen Home.');
          await store.begin(identity(), trip);
          await Location.startLocationUpdatesAsync(taskName, {
            accuracy: Location.Accuracy.High,
            timeInterval: 1000,
            distanceInterval: 0,
            foregroundService: {
              notificationTitle: 'RoadMetrics is recording',
              notificationBody: 'Open RoadMetrics to view or end your trip.',
              notificationColor: '#0F766E',
              killServiceOnDestroy: true,
            },
          });
          processRecordingTripId = trip.id;
        });
        if (disposed) {
          await stopBackgroundRecording('Recording interrupted', identity());
          return null;
        }
        emit({ phase: 'recording', trip: (await store.read(identity())) ?? trip });
        return trip;
      } catch (error) {
        if (profile && state.trip)
          await stopBackgroundRecording('Location collection interrupted', identity()).catch(
            () => undefined,
          );
        const retained = profile
          ? await store
              .read({ accountId: profile.account_id, profileId: profile.id })
              .catch(() => null)
          : null;
        emit({
          trip: retained ?? previous,
          phase: retained || previous ? 'interrupted' : 'idle',
          message: error instanceof Error ? error.message : String(error),
        });
        return null;
      } finally {
        operation = null;
      }
    })();
    return operation.then(() => undefined);
  }
  function end(): Promise<Trip | null> {
    if (initialization) return initialization.then(() => end());
    if (operation) return operation;
    if (disposed || !state.trip || !profile) return Promise.resolve(null);
    if (state.phase === 'saved') return Promise.resolve(state.trip);
    const owner = identity();
    revision++;
    emit({ phase: 'saving', message: 'Saving trip...' });
    operation = (async () => {
      let completed = state.trip!;
      try {
        try {
          completed = await store.finish(owner);
        } finally {
          // Stop GPS even when writing the end checkpoint fails.
          await stopNative();
        }
        completed = { ...completed, samples: validateTripQuality(completed).samples };
        await store.update(owner, completed);
        emit({ trip: completed });
        await verify();
        await deps.save({ ...completed, status: 'saved' }, owner.accountId);
        await store.clear(owner);
        const saved: Trip = { ...completed, status: 'saved' };
        emit({ trip: saved, phase: 'saved', message: 'Trip saved. Open Trips to review it.' });
        return saved;
      } catch (error) {
        if (error instanceof DeletedTripError) {
          await store.clear(owner);
          emit({
            trip: null,
            phase: 'idle',
            message: 'This trip was deleted. You can start a new recording.',
          });
          return null;
        }
        if (!completed.endedAt) {
          const retained = await store.read(owner).catch(() => null);
          completed = retained ?? completed;
        }
        const failed: Trip = {
          ...completed,
          status: completed.endedAt ? 'save-failed' : 'interrupted',
        };
        await store.update(owner, failed).catch(() => undefined);
        emit({
          trip: failed,
          phase: failed.endedAt ? 'save-failed' : 'interrupted',
          message: `Save failed. Retry uses the same trip. ${error instanceof Error ? error.message : String(error)}`,
        });
        return failed;
      } finally {
        operation = null;
      }
    })();
    return operation;
  }
  async function interrupt(reason: string) {
    if (initialization) await initialization;
    if (disposed) return;
    revision++;
    await stopBackgroundRecording(reason);
    await refresh();
    emit({ message: reason });
  }
  return {
    initialize,
    start,
    end,
    interrupt,
    async confirmSaved(ids: readonly string[]) {
      if (!state.trip?.endedAt || !ids.includes(state.trip.id)) return;
      await store.clear(identity());
      emit({ phase: 'saved', trip: { ...state.trip, status: 'saved' }, message: '' });
    },
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    flush: () => store.flush(),
    // Native collection belongs to the trip, not to the currently visible screen.
    dispose() {
      revision++;
      if (profile && !state.trip) setBackgroundRecordingLock(profile.account_id, profile.id, null);
      disposed = true;
      unsubscribeStore();
      listeners.clear();
    },
  };
}
