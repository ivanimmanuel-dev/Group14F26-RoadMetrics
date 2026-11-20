import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import RouteMap from '@/components/trips/route-map';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { formatDuration, formatLongDate, formatTime, sourceLabel } from '@/lib/trip-format';
import { buildTripRoute, type TripRoute } from '@/lib/trip-route';
import {
  cloudSharedResults, SharedRoutePageSize, SharedTripPageSize,
  type SharedDriver, type SharedTripPage,
} from '@/storage/cloud-shared-results';

type Selection = { driverId: string; offset: number; tripId?: string };
type ScreenState =
  | { kind: 'loading' | 'error' | 'unavailable' }
  | { kind: 'drivers'; drivers: SharedDriver[] }
  | { kind: 'trips'; driver: SharedDriver; page: SharedTripPage; route?: TripRoute };

export default function SharedTripsScreen() {
  const profile = useSelectedDriverProfile();
  return <SharedTrips key={profile.account_id} />;
}

function SharedTrips() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const request = useRef(0);

  const load = useCallback(async () => {
    const generation = ++request.current;
    const current = () => generation === request.current;
    setState({ kind: 'loading' });

    try {
      const drivers = await cloudSharedResults.listDrivers();
      if (!current()) return;
      if (!selection) {
        setState({ kind: 'drivers', drivers });
        return;
      }
      const driver = drivers.find(row => row.id === selection.driverId);
      if (!driver) {
        setState({ kind: 'unavailable' });
        return;
      }
      const page = await cloudSharedResults.listTrips(driver.id, selection.offset);
      if (!current()) return;
      if (!page || (selection.tripId && !page.trips.some(trip => trip.id === selection.tripId))) {
        setState({ kind: 'unavailable' });
        return;
      }
      if (!selection.tripId || page.scope !== 'summary_and_route') {
        setState({ kind: 'trips', driver, page });
        return;
      }

      const first = await cloudSharedResults.getRoute(driver.id, selection.tripId);
      if (!current()) return;
      if (!first) {
        setState({ kind: 'unavailable' });
        return;
      }
      const samples = [...first.samples];
      let batch = first.samples;
      while (batch.length === SharedRoutePageSize) {
        const next = await cloudSharedResults.getRoute(driver.id, selection.tripId, batch[batch.length - 1].sequence);
        if (!current()) return;
        if (!next) {
          setState({ kind: 'unavailable' });
          return;
        }
        batch = next.samples;
        samples.push(...batch);
      }
      const route = buildTripRoute({
        id: first.tripId, driverProfileId: first.driverProfileId, startedAt: first.startedAt,
        endedAt: first.endedAt, source: first.source, status: 'saved', interruptions: first.interruptions,
        samples: samples.map(sample => ({ ...sample, source: first.source, speed: null, speedUnit: 'm/s' })),
      });
      setState({ kind: 'trips', driver, page, route });
    } catch {
      if (current()) setState({ kind: 'error' });
    }
  }, [selection]);

  useFocusEffect(useCallback(() => {
    void load();
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') void load();
      else {
        request.current++;
        setState({ kind: 'loading' });
      }
    });
    return () => {
      request.current++;
      subscription.remove();
    };
  }, [load]));

  function show(next: Selection | null) {
    request.current++;
    setState({ kind: 'loading' });
    setSelection(next);
  }

  return <ScreenSafeArea style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content}>
      <Link href="/trips" style={styles.link}>Back to Trips</Link>
      {selection && <Action label="Back to shared drivers" onPress={() => show(null)} />}
      {selection?.tripId && <Action label="Back to shared trips"
        onPress={() => show({ driverId: selection.driverId, offset: selection.offset })} />}
      <Text accessibilityRole="header" style={styles.title}>Shared driving results</Text>
      {state.kind === 'loading' && <LoadingMessage label="Loading shared results" />}
      {state.kind === 'error' && <StateMessage title="Could not load shared results"
        message="Check your connection and try again." isError actionLabel="Retry" onAction={() => void load()} />}
      {state.kind === 'unavailable' && <StateMessage title="Shared result unavailable"
        message="This driver or trip may no longer be shared with you." />}
      {state.kind === 'drivers' && (state.drivers.length ? state.drivers.map(driver =>
        <Action key={driver.id} label={driver.displayName} onPress={() => show({ driverId: driver.id, offset: 0 })} />
      ) : <StateMessage title="No shared drivers" message="Drivers shared with your account will appear here." />)}
      {state.kind === 'trips' && selection && <>
        <Text accessibilityRole="header" style={styles.heading}>{state.driver.displayName}</Text>
        <Text>{state.page.scope === 'summary_and_route' ? 'Summaries and routes' : 'Summaries only'}</Text>
        {state.page.trips.length === 0 && <StateMessage title="No trips on this page"
          message="Saved trips shared with your account will appear here." />}
        {state.page.trips.filter(trip => !selection.tripId || trip.id === selection.tripId).map(trip =>
          <View key={trip.id} style={styles.card}>
            <Text style={styles.heading}>{formatLongDate(trip.startedAt)} · {formatTime(trip.startedAt)}</Text>
            <Text>{trip.isExample ? 'Imported test data' : sourceLabel(trip.source)} · {formatDuration(trip.durationSeconds)}</Text>
            <Text>{trip.score !== null ? 'Score ' + trip.score
              : trip.analysisStatus === 'insufficient-data' ? 'Insufficient data for a score' : 'Score unavailable'}</Text>
            {!selection.tripId && state.page.scope === 'summary_and_route' && <Action label="View route"
              onPress={() => show({ ...selection, tripId: trip.id })} />}
          </View>
        )}
        {state.route && <RouteMap route={state.route} />}
        {!selection.tripId && <View style={styles.pages}>
          {selection.offset > 0 && <Action label="Previous trips" onPress={() =>
            show({ ...selection, offset: Math.max(selection.offset - SharedTripPageSize, 0) })} />}
          {state.page.trips.length === SharedTripPageSize && <Action label="More trips" onPress={() =>
            show({ ...selection, offset: selection.offset + SharedTripPageSize })} />}
        </View>}
      </>}
      {state.kind !== 'loading' && state.kind !== 'error' && <Action label="Refresh shared results" onPress={() => void load()} />}
    </ScrollView>
  </ScreenSafeArea>;
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" style={styles.button} onPress={onPress}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 24, paddingBottom: 120, gap: 12 },
  title: { color: Palette.text, fontSize: 28, fontWeight: '700' },
  heading: { color: Palette.text, fontSize: 18, fontWeight: '600' },
  link: { paddingVertical: 12, color: Palette.teal },
  card: { backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 16, gap: 8 },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: MinTouchTarget, justifyContent: 'center', padding: 12,
    borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control },
  buttonText: { color: Palette.teal, fontWeight: '600' },
});
