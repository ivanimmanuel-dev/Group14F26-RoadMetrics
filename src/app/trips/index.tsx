import PendingTripSaves from '@/components/pending-trip-saves';
import DevelopmentCsvImport from '@/components/development-csv-import';
import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { statisticsExampleTrip } from '@/fixtures/trips';
import { formatDuration, formatShortDate, sourceLabel, statusLabel } from '@/lib/trip-format';
import {
  filterTripHistory,
  groupByMonth,
  loadTripHistory,
  type TripHistoryFilter,
  type TripHistoryRow,
} from '@/lib/trip-history';
import { cloudTrips } from '@/storage/cloud-trips';
import type { DriverProfile } from '@/lib/auth';

const FILTERS: { value: TripHistoryFilter; label: string }[] = [
  { value: 'all', label: 'All trips' },
  { value: 'gps', label: 'Live' },
  { value: 'csv', label: 'Imported' },
];

type HistoryState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: TripHistoryRow[] };

export default function TripsScreen() {
  const profile = useSelectedDriverProfile();
  return <SelectedDriverTrips key={`${profile.account_id}:${profile.id}`} profile={profile} />;
}

function SelectedDriverTrips({ profile }: { profile: DriverProfile }) {
  const driverProfileId = profile.id;
  const [state, setState] = useState<HistoryState>({ kind: 'loading' });
  const [filter, setFilter] = useState<TripHistoryFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // Every load replaces the list, so a trip can never show up twice after a refresh.
  const load = useCallback(async (propagateError = false) => {
    try {
      setState({ kind: 'ready', rows: await loadTripHistory(cloudTrips.listTripSummaries, profile.id) });
    } catch (error) {
      setState({ kind: 'error' });
      if (propagateError) throw error;
    }
  }, [profile.id]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function retry() {
    setState({ kind: 'loading' });
    void load();
  }

  async function saveExample() {
    setSaving(true);
    setSaveFailed(false);
    try {
      await cloudTrips.saveTrip({ ...statisticsExampleTrip, id: randomUUID(), driverProfileId: profile.id }, profile.account_id);
      await load();
    } catch {
      setSaveFailed(true);
    }
    setSaving(false);
  }

  function openTrip(tripId: string) {
    router.push({ pathname: '/trips/[tripId]', params: { tripId, driverProfileId } });
  }

  const rows = state.kind === 'ready' ? state.rows : [];
  const visibleRows = filterTripHistory(rows, filter);

  return (
    <ScreenSafeArea style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Text accessibilityRole="header" style={styles.title}>Your trips</Text>
        <Link href="/trips/shared">Shared with me</Link>
        <Text style={styles.subtitle}>Every drive in one place.</Text>
        <PendingTripSaves onSynced={() => { void load(); }} />
        <DevelopmentCsvImport onImported={async trip => {
          if (trip.driverProfileId !== profile.id) throw Error('The selected driver changed.');
          await load(true);
        }} />

        <View accessibilityRole="tablist" style={styles.filters}>
          {FILTERS.map(item => {
            const selected = item.value === filter;
            return (
              <Pressable
                key={item.value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setFilter(item.value)}
                style={[styles.filter, selected && styles.filterSelected]}>
                <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {state.kind === 'loading' ? <LoadingMessage label="Loading your trips" /> : null}

        {state.kind === 'error' ? (
          <StateMessage
            isError
            title="Trips could not be loaded"
            message="Your saved trips could not be loaded. Check your connection and retry."
            actionLabel="Retry"
            onAction={retry}
          />
        ) : null}

        {state.kind === 'ready' && rows.length === 0 ? (
          <StateMessage
            title="No trips yet"
            message="Trips you record or import will appear here. You can save an example trip to see how the list looks."
            actionLabel={saving ? 'Saving…' : 'Save example trip'}
            actionDisabled={saving}
            onAction={saveExample}
          />
        ) : null}
        {saveFailed ? <Text accessibilityRole="alert" style={styles.inlineError}>The example trip could not be saved. Please try again.</Text> : null}

        {rows.length > 0 && visibleRows.length === 0 ? (
          <StateMessage
            title="No matching trips"
            message={`You have no ${filter === 'gps' ? 'live' : 'imported'} trips. Choose All trips to see everything.`}
          />
        ) : null}

        {groupByMonth(visibleRows).map(group => (
          <View key={group.heading} style={styles.group}>
            <Text accessibilityRole="header" style={styles.groupHeading}>{group.heading.toUpperCase()}</Text>
            {group.rows.map(row => <TripRow key={row.id} row={row} onPress={() => openTrip(row.id)} />)}
          </View>
        ))}
      </ScrollView>
    </ScreenSafeArea>
  );
}

const analysisLabels: Record<TripHistoryRow['analysisStatus'], string> = {
  complete: 'Analysis complete',
  'insufficient-data': 'Insufficient data for a score',
  missing: 'No saved analysis',
};

function TripRow({ row, onPress }: { row: TripHistoryRow; onPress: () => void }) {

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.rowIcon}>
        <Image source={require('@/assets/images/tabIcons/explore.png')} tintColor={Palette.textSecondary} style={styles.rowIconImage} />
      </View>
      <View style={styles.rowMain}>
        <Text style={styles.rowTitle}>{row.title}</Text>
        <Text style={styles.rowMeta}>{formatShortDate(row.startedAt)} · {formatDuration(row.durationSeconds)}</Text>
        <View style={styles.chips}>
          <Text style={styles.chip}>{sourceLabel(row.source)}</Text>
          {row.isExample && row.source === 'csv' ? <Text style={styles.chip}>Imported test data</Text> : null}
          {row.status !== 'saved' ? <Text style={[styles.chip, styles.chipWarn]}>{statusLabel(row.status)}</Text> : null}
          <Text style={styles.chip}>{analysisLabels[row.analysisStatus]}</Text>
        </View>
      </View>
      <View style={styles.score}>
        <Text style={[styles.scoreValue, row.score === null && styles.scoreMissing]}>{row.score ?? '--'}</Text>
        <Text style={styles.scoreLabel}>score</Text>
      </View>
      <Text style={styles.arrow}>→</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 20, paddingBottom: 48, gap: 16, width: '100%', maxWidth: 680, alignSelf: 'center' },
  title: { fontSize: 32, fontWeight: '700', color: Palette.text },
  subtitle: { fontSize: 15, color: Palette.textSecondary, marginTop: -8 },
  filters: { flexDirection: 'row', backgroundColor: Palette.surface, borderRadius: Radius.control, padding: 4 },
  filter: { flex: 1, minHeight: MinTouchTarget - 8, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.control - 4 },
  filterSelected: { backgroundColor: Palette.background },
  filterText: { fontSize: 15, color: Palette.textSecondary },
  filterTextSelected: { color: Palette.text, fontWeight: '700' },
  group: { gap: 12 },
  groupHeading: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: Palette.textSecondary },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: MinTouchTarget,
    padding: 16,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  pressed: { backgroundColor: Palette.surface },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.control - 4,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconImage: { width: 20, height: 20 },
  rowMain: { flex: 1, gap: 4 },
  arrow: { fontSize: 18, color: Palette.textSecondary },
  rowTitle: { fontSize: 17, fontWeight: '700', color: Palette.text },
  rowMeta: { fontSize: 14, color: Palette.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: {
    fontSize: 12,
    color: Palette.textSecondary,
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  chipWarn: { color: Palette.amber, backgroundColor: Palette.amberSoft, fontWeight: '600' },
  score: { alignItems: 'center', minWidth: 48 },
  scoreValue: { fontSize: 26, fontWeight: '700', color: Palette.teal },
  scoreMissing: { color: Palette.textSecondary },
  scoreLabel: { fontSize: 12, color: Palette.textSecondary },
  inlineError: { color: Palette.danger, fontSize: 14 },
});
