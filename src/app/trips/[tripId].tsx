import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import DeleteTripControl from '@/components/trips/delete-trip-control';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import RouteMap from '@/components/trips/route-map';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import {
  formatDuration,
  formatLongDate,
  formatSpeedKmh,
  formatTime,
  formatTimeWithSeconds,
} from '@/lib/trip-format';
import { tripTitle } from '@/lib/trip-history';
import { loadTripWithStatistics } from '@/lib/trip-statistics';
import { buildTripRoute } from '@/lib/trip-route';
import { cloudTrips } from '@/storage/cloud-trips';

type Result = Awaited<ReturnType<typeof loadTripWithStatistics>>;
type ScreenState =
  { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; result: Result };

export default function SavedTripScreen() {
  const params = useLocalSearchParams<{ tripId?: string; driverProfileId?: string }>();
  const tripId = params.tripId;
  const profileId = params.driverProfileId;
  return <SavedTripDetails key={`${profileId}:${tripId}`} tripId={tripId} profileId={profileId} />;
}

function SavedTripDetails({ tripId, profileId }: { tripId?: string; profileId?: string }) {
  const [state, setState] = useState<ScreenState>({ kind: tripId && profileId ? 'loading' : 'missing' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (
        typeof tripId !== 'string' ||
        !tripId.trim() ||
        typeof profileId !== 'string' ||
        !profileId.trim()
      ) {
        setState({ kind: 'missing' });
        return;
      }
      let active = true;
      loadTripWithStatistics(cloudTrips.getTrip, profileId, tripId)
        .then((result) => {
          if (active) setState({ kind: 'ready', result });
        })
        .catch((error) => {
          if (active)
            setState({ kind: error instanceof SavedTripNotFoundError ? 'missing' : 'error' });
        });
      return () => {
        active = false;
      };
      // Retry changes the callback so the focused screen starts a new load.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profileId, tripId, attempt]),
  );

  function retry() {
    setState({ kind: 'loading' });
    setAttempt((value) => value + 1);
  }

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {state.kind === 'loading' ? <LoadingMessage label="Loading trip" /> : null}
        {state.kind === 'missing' ? (
          <StateMessage
            title="Trip not available"
            message="This trip may have been deleted or belong to another account."
          />
        ) : null}
        {state.kind === 'error' ? (
          <StateMessage
            isError
            title="Trip could not be loaded"
            message="Check your connection and try again."
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {state.kind === 'ready' ? (
          <>
            <TripDetails result={state.result} />
            <DeleteTripControl
              trip={state.result.trip}
              onDeleted={() => {
                setState({ kind: 'missing' });
                router.replace('/trips');
              }}
            />
          </>
        ) : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}

function TripDetails({ result }: { result: Result }) {
  const { trip, statistics } = result;
  const title = trip.isExample ? 'Example trip' : tripTitle(trip.startedAt);
  const route = useMemo(() => buildTripRoute(trip), [trip]);
  const interrupted = (trip.interruptions?.length ?? 0) > 0;
  const routeNote =
    route.points.length === 0
      ? null
      : interrupted
        ? 'Location tracking paused during this trip'
        : route.hasGaps
          ? 'Some sections of this route are missing.'
          : null;

  return (
    <>
      <View style={styles.tripHeader}>
        <View style={styles.headerRow}>
          <Text accessibilityRole="header" style={styles.tripTitle}>
            {title}
          </Text>
          <Text style={styles.badge}>{trip.source === 'gps' ? 'Recorded' : 'Imported'}</Text>
        </View>
        <Text style={styles.date}>
          {trip.startedAt
            ? formatLongDate(trip.startedAt, { locale: 'en-GB' }) +
              ' at ' +
              formatTime(trip.startedAt, { locale: 'en-US' }).toLowerCase()
            : 'Date unavailable'}
        </Text>
      </View>

      <RouteMap route={route} />
      {routeNote && <Text style={styles.routeNote}>{routeNote}</Text>}

      <View style={styles.tiles}>
        <View style={styles.tile}>
          <Text style={styles.tileValue}>{formatDuration(statistics.durationSeconds)}</Text>
          <Text style={styles.tileLabel}>Duration</Text>
        </View>
        <View style={styles.tile}>
          <Text style={styles.tileValue}>
            {formatSpeedKmh(statistics.maximumSpeedKmh)}
            {statistics.maximumSpeedKmh !== null && <Text style={styles.tileUnit}> km/h</Text>}
          </Text>
          <Text style={styles.tileLabel}>Max speed</Text>
        </View>
      </View>

      <View style={styles.timeline}>
        <Text accessibilityRole="header" style={styles.section}>
          Trip timeline
        </Text>
        <TimelineRow connected label="Trip started" value={formatTimeWithSeconds(trip.startedAt)} />
        <TimelineRow label="Trip ended" value={formatTimeWithSeconds(trip.endedAt)} />
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.push({
            pathname: '/trips/analysis/[tripId]',
            params: { tripId: trip.id, driverProfileId: trip.driverProfileId },
          })
        }
        style={({ pressed }) => [styles.analysisButton, pressed && styles.pressed]}
      >
        <View style={styles.analysisIcon}>
          <Svg aria-hidden width={19} height={19} viewBox="0 0 24 24" fill="none">
            <Path
              d="M4 4v16h16M8 15l4-4 3 2 5-6"
              stroke={Palette.navyText}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </View>
        <Text style={styles.analysisButtonText}>View driving analysis</Text>
      </Pressable>
    </>
  );
}

function TimelineRow({
  label,
  value,
  connected = false,
}: {
  label: string;
  value: string;
  connected?: boolean;
}) {
  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineTrack} aria-hidden>
        {connected && <View style={styles.timelineConnector} />}
        <View style={styles.dot} />
      </View>
      <View style={styles.timelineEntry}>
        <Text style={styles.timelineLabel}>{label}</Text>
        <Text style={styles.timelineValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: {
    padding: 20,
    paddingBottom: 48,
    gap: 16,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  tripHeader: { gap: 4 },
  tripTitle: {
    flexShrink: 1,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: Palette.text,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  date: { fontSize: 15, color: Palette.textSecondary },
  badge: {
    fontSize: 12,
    color: Palette.textSecondary,
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1,
    minWidth: 0,
    alignItems: 'stretch',
    justifyContent: 'center',
    backgroundColor: Palette.surface,
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 10,
    gap: 5,
  },
  tileValue: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
    color: Palette.text,
    fontVariant: ['tabular-nums'],
  },
  tileLabel: { fontSize: 13, textAlign: 'center', color: Palette.textSecondary },
  tileUnit: { fontSize: 13, fontWeight: '600', letterSpacing: 0, color: Palette.textSecondary },
  section: { fontSize: 16, fontWeight: '700', color: Palette.text },
  routeNote: {
    backgroundColor: Palette.amberSoft,
    color: Palette.amber,
    borderRadius: Radius.control,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  timeline: { gap: 12, paddingVertical: 4 },
  timelineEntry: { flex: 1, minWidth: 0, gap: 3 },
  timelineRow: { flexDirection: 'row', gap: 10, paddingLeft: 4 },
  timelineTrack: { width: 12, alignItems: 'center' },
  timelineConnector: {
    position: 'absolute',
    width: 1,
    top: 9,
    bottom: -21,
    backgroundColor: Palette.border,
  },
  dot: { width: 8, height: 8, marginTop: 5, borderRadius: 4, backgroundColor: Palette.teal },
  timelineLabel: { fontSize: 15, fontWeight: '600', color: Palette.text },
  timelineValue: { fontSize: 14, color: Palette.textSecondary },
  analysisButton: {
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 42,
    borderRadius: Radius.control,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  analysisIcon: { position: 'absolute', left: 16 },
  pressed: { opacity: 0.8 },
  analysisButtonText: {
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    color: Palette.navyText,
  },
});
