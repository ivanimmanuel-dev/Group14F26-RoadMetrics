import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import DeleteTripControl from '@/components/trips/delete-trip-control';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import RouteMap from '@/components/trips/route-map';
import { TripAnalysisStatus } from '@/components/trips/trip-analysis-status';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import { statisticsExampleTrip } from '@/fixtures/trips';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import {
  formatDuration,
  formatLongDate,
  formatSpeedKmh,
  formatTime,
  formatTimeWithSeconds,
  sourceLabel,
} from '@/lib/trip-format';
import { collectionNotices } from '@/lib/trip-history';
import { loadTripWithStatistics } from '@/lib/trip-statistics';
import { validateTripQuality } from '@/lib/trip-quality';
import { buildTripRoute } from '@/lib/trip-route';
import { cloudTrips } from '@/storage/cloud-trips';

type Result = Awaited<ReturnType<typeof loadTripWithStatistics>>;
type ScreenState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'ready'; result: Result };

export default function SavedTripScreen() {
  const params = useLocalSearchParams<{ tripId?: string; driverProfileId?: string }>();
  const tripId = params.tripId ?? statisticsExampleTrip.id;
  const profileId = params.driverProfileId ?? statisticsExampleTrip.driverProfileId;
  return <SavedTripDetails key={`${profileId}:${tripId}`} tripId={tripId} profileId={profileId} />;
}

function SavedTripDetails({ tripId, profileId }: { tripId: string; profileId: string }) {
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setState({ kind: 'loading' });
    loadTripWithStatistics(cloudTrips.getTrip, profileId, tripId)
      .then(result => { if (active) setState({ kind: 'ready', result }); })
      .catch(error => {
        if (active) setState({ kind: error instanceof SavedTripNotFoundError ? 'missing' : 'error' });
      });
    return () => { active = false; setState({ kind: 'loading' }); };
  // Retry changes the callback so the focused screen starts a new load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, tripId, attempt]));

  function retry() {
    setState({ kind: 'loading' });
    setAttempt(value => value + 1);
  }

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {state.kind === 'loading' ? <LoadingMessage label="Loading trip" /> : null}
        {state.kind === 'missing' ? (
          <StateMessage
            title="Trip not available"
            message="This trip does not exist, or you do not have access to it. Go back to choose another trip."
          />
        ) : null}
        {state.kind === 'error' ? (
          <StateMessage
            isError
            title="Trip could not be loaded"
            message="This trip could not be opened. Try again, or go back to your trips."
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {state.kind === 'ready' ? <>
          <TripDetails result={state.result} />
          <DeleteTripControl trip={state.result.trip} onDeleted={() => {
            setState({ kind: 'missing' });
            router.replace('/trips');
          }} />
        </> : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}

function TripDetails({ result }: { result: Result }) {
  const { trip, statistics } = result;
  const isExample = trip.isExample === true;
  const quality = validateTripQuality(trip);
  const route = buildTripRoute(trip);
  const hasRoute = route.points.length > 0;

  return (
    <>
      {isExample ? <Text accessibilityRole="header" style={styles.section}>Example trip</Text> : null}
      {isExample && trip.source === 'csv' ? <Text style={styles.body}>Imported test data</Text> : null}
      <View style={styles.headerRow}>
        <Text style={styles.date}>
          {trip.startedAt ? `${formatLongDate(trip.startedAt)} · ${formatTime(trip.startedAt)}` : 'Date unavailable'}
        </Text>
        <Text style={styles.badge}>{sourceLabel(trip.source)}</Text>
      </View>

      <RouteMap route={route} />

      <View style={styles.tiles}>
        <View style={styles.tile}>
          <Text style={styles.tileValue} numberOfLines={Platform.OS === 'web' ? undefined : 1} adjustsFontSizeToFit>{formatDuration(statistics.durationSeconds)}</Text>
          <Text style={styles.tileLabel}>Duration</Text>
        </View>
        <View style={styles.tile}>
          <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>{formatSpeedKmh(statistics.maximumSpeedKmh)}</Text>
          <Text style={styles.tileLabel}>Max speed km/h</Text>
        </View>
      </View>

      <Text accessibilityRole="header" style={styles.section}>Trip timeline</Text>
      <TimelineRow label="Trip started" value={formatTimeWithSeconds(trip.startedAt)} />
      <TimelineRow label="Trip ended" value={formatTimeWithSeconds(trip.endedAt)} />

      <Text accessibilityRole="header" style={styles.section}>Collection</Text>
      <View style={styles.card}>
        <Text style={styles.body}>{trip.samples.length.toLocaleString()} readings recorded</Text>
        <Text style={styles.body}>{hasRoute ? 'Route recorded.' : 'Route unavailable for this trip.'}</Text>
        <Text style={styles.body}>Route coverage: {quality.coverage === null ? 'Unavailable' : Math.round(quality.coverage * 100) + '%'}</Text>
        <Text style={styles.body}>Unusable route intervals: {quality.gaps.length}</Text>
        <Text style={styles.body}>Collection interruptions: {trip.interruptions?.length ?? 0}</Text>
      </View>
      {collectionNotices(trip).map(notice => (
        <View key={notice} accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.noticeTitle}>Collection gaps found</Text>
          <Text style={styles.noticeBody}>{notice}</Text>
        </View>
      ))}

      <Text accessibilityRole="header" style={styles.section}>Driving analysis</Text>
      <TripAnalysisStatus profileId={trip.driverProfileId} tripId={trip.id} />
      <View style={styles.card}>
        <Text style={styles.body}>See how the score for this trip was calculated and which events shaped it.</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({
            pathname: '/trips/analysis/[tripId]',
            params: { tripId: trip.id, driverProfileId: trip.driverProfileId },
          })}
          style={styles.analysisButton}>
          <Text style={styles.analysisButtonText}>View driving analysis</Text>
        </Pressable>
      </View>
    </>
  );
}

function TimelineRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.timelineRow}>
      <View style={styles.dot} />
      <View>
        <Text style={styles.timelineLabel}>{label}</Text>
        <Text style={styles.timelineValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 20, paddingBottom: 48, gap: 16, width: '100%', maxWidth: 680, alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  date: { flexShrink: 1, fontSize: 15, color: Palette.textSecondary },
  badge: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.teal,
    backgroundColor: Palette.tealSoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 16, gap: 4 },
  tileValue: { fontSize: 28, fontWeight: '700', color: Palette.text },
  tileLabel: { fontSize: 13, color: Palette.textSecondary },
  section: { fontSize: 18, fontWeight: '700', color: Palette.text, marginTop: 8 },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 4 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Palette.teal },
  timelineLabel: { fontSize: 15, fontWeight: '600', color: Palette.text },
  timelineValue: { fontSize: 14, color: Palette.textSecondary },
  card: { backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 16, gap: 10 },
  body: { fontSize: 15, lineHeight: 22, color: Palette.textSecondary },
  notice: { backgroundColor: Palette.amberSoft, borderRadius: Radius.card, padding: 16, gap: 4 },
  noticeTitle: { fontSize: 15, fontWeight: '700', color: Palette.amber },
  noticeBody: { fontSize: 14, lineHeight: 20, color: Palette.amber },
  analysisButton: {
    minHeight: 48,
    borderRadius: Radius.control,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  analysisButtonText: { fontSize: 16, fontWeight: '600', color: Palette.navyText },
});
