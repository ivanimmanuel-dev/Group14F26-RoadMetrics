import PendingTripSaves from '@/components/pending-trip-saves';
import DevelopmentCsvImport from '@/components/development-csv-import';
import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import Svg, { Path } from 'react-native-svg';
import { randomUUID } from 'expo-crypto';
import { router, useFocusEffect } from 'expo-router';
import { FadePressable } from '@/components/trips/fade-pressable';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { statisticsExampleTrip } from '@/fixtures/trips';
import { formatDuration, formatShortDate, formatTime } from '@/lib/trip-format';
import {
  filterTripHistory,
  groupByMonth,
  buildTripHistory,
  type TripHistoryEntry,
  type TripHistoryFilter,
  type TripHistoryRow,
} from '@/lib/trip-history';
import { invalidateReadCache } from '@/lib/read-cache';
import { cloudTrips } from '@/storage/cloud-trips';
import type { DriverProfile } from '@/lib/auth';

const FILTERS: { value: TripHistoryFilter; label: string }[] = [
  { value: 'all', label: 'All trips' },
  { value: 'gps', label: 'Recorded' },
  { value: 'csv', label: 'Imported' },
];

type HistoryState =
  { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; rows: TripHistoryRow[] };

export default function TripsScreen() {
  const profile = useSelectedDriverProfile();
  return <SelectedDriverTrips key={`${profile.account_id}:${profile.id}`} profile={profile} />;
}

function SelectedDriverTrips({ profile }: { profile: DriverProfile }) {
  const driverProfileId = profile.id;
  const [state, setState] = useState<HistoryState>({ kind: 'loading' });
  const [filter, setFilter] = useState<TripHistoryFilter>('all');
  const [filterTrackWidth, setFilterTrackWidth] = useState(0);
  const [filterPosition] = useState(() => new Animated.Value(0));
  const [reducedMotion, setReducedMotion] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReducedMotion(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const selectedIndex = FILTERS.findIndex((item) => item.value === filter);
    if (reducedMotion || !filterTrackWidth) {
      filterPosition.setValue(selectedIndex);
      return;
    }
    const slide = Animated.timing(filterPosition, {
      toValue: selectedIndex,
      duration: 155,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    slide.start();
    return () => slide.stop();
  }, [filter, filterPosition, filterTrackWidth, reducedMotion]);

  const historySnapshot = useRef<{
    entries: readonly TripHistoryEntry[];
    rows: TripHistoryRow[];
  } | null>(null);
  const historyRequest = useRef(0);
  // Reuse the formatted list when an owned cache read returns the same snapshot.
  const load = useCallback(
    async (propagateError = false) => {
      const request = ++historyRequest.current;
      try {
        const entries = await cloudTrips.listTripSummaries(profile.id);
        if (request !== historyRequest.current) return;
        const rows =
          historySnapshot.current?.entries === entries
            ? historySnapshot.current.rows
            : buildTripHistory(entries);
        historySnapshot.current = { entries, rows };
        setState((current) =>
          current.kind === 'ready' && current.rows === rows ? current : { kind: 'ready', rows },
        );
      } catch (error) {
        if (request === historyRequest.current) setState({ kind: 'error' });
        if (propagateError) throw error;
      }
    },
    [profile.id],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        historyRequest.current++;
      };
    }, [load]),
  );

  async function refresh() {
    invalidateReadCache();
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
      await cloudTrips.saveTrip(
        { ...statisticsExampleTrip, id: randomUUID(), driverProfileId: profile.id },
        profile.account_id,
      );
      await load();
    } catch {
      setSaveFailed(true);
    }
    setSaving(false);
  }

  const openTrip = useCallback(
    (tripId: string) => {
      router.push({ pathname: '/trips/[tripId]', params: { tripId, driverProfileId } });
    },
    [driverProfileId],
  );

  const rows = useMemo(() => (state.kind === 'ready' ? state.rows : []), [state]);
  const monthGroups = useMemo(() => groupByMonth(rows), [rows]);
  const visibleGroups = useMemo(() => {
    if (filter === 'all') return monthGroups;
    return monthGroups
      .map((group) => ({
        ...group,
        rows: filterTripHistory(group.rows, filter),
      }))
      .filter((group) => group.rows.length > 0);
  }, [filter, monthGroups]);
  const sections = useMemo(
    () =>
      visibleGroups.map((group) => ({
        key: group.heading,
        heading: group.heading,
        data: group.rows,
      })),
    [visibleGroups],
  );

  return (
    <ScreenSafeArea style={styles.screen}>
      <SectionList
        contentContainerStyle={styles.content}
        sections={sections}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => <TripRow row={item} onOpen={openTrip} />}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={styles.groupHeading}>
            {section.heading.toUpperCase()}
          </Text>
        )}
        ItemSeparatorComponent={TripSeparator}
        stickySectionHeadersEnabled={false}
        refreshing={refreshing}
        onRefresh={refresh}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>
                Your trips
              </Text>
              <FadePressable
                href="/trips/shared"
                accessibilityRole="link"
                style={styles.sharedLink}
                onPress={() => router.push('/trips/shared')}
              >
                <Text style={styles.sharedLinkText}>Shared with me</Text>
              </FadePressable>
            </View>

            <View style={styles.filters}>
              <View
                accessibilityRole="tablist"
                style={styles.filterTrack}
                onLayout={({ nativeEvent }) => setFilterTrackWidth(nativeEvent.layout.width)}
              >
                {!reducedMotion && filterTrackWidth > 0 && (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.filterThumb,
                      {
                        width: filterTrackWidth / FILTERS.length,
                        transform: [
                          {
                            translateX: Animated.multiply(
                              filterPosition,
                              filterTrackWidth / FILTERS.length,
                            ),
                          },
                        ],
                      },
                    ]}
                  />
                )}
                {FILTERS.map((item) => {
                  const selected = item.value === filter;
                  return (
                    <Pressable
                      key={item.value}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      onPress={() => setFilter(item.value)}
                      style={[
                        styles.filter,
                        selected && (reducedMotion || !filterTrackWidth) && styles.filterSelected,
                      ]}
                    >
                      <Text style={[styles.filterText, selected && styles.filterTextSelected]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <PendingTripSaves
              onSynced={() => {
                void load();
              }}
            />

            {state.kind === 'loading' ? <LoadingMessage label="Loading your trips" /> : null}

            {state.kind === 'error' ? (
              <StateMessage
                isError
                title="Trips could not be loaded"
                message="Check your connection and retry."
                actionLabel="Retry"
                onAction={retry}
              />
            ) : null}

            {state.kind === 'ready' && rows.length === 0 ? (
              <StateMessage
                title="No trips yet"
                message="Recorded and imported trips appear here."
                actionLabel={saving ? 'Saving…' : 'Save example trip'}
                actionDisabled={saving}
                onAction={saveExample}
              />
            ) : null}
            {saveFailed ? (
              <View accessibilityRole="alert" style={styles.exampleSaveNotice}>
                <Text style={styles.exampleSaveTitle}>The example trip could not be saved.</Text>
                <Text style={styles.exampleSaveMessage}>Please try again.</Text>
              </View>
            ) : null}

            {rows.length > 0 && visibleGroups.length === 0 ? (
              <StateMessage
                title="No matching trips"
                message={`You have no ${filter === 'gps' ? 'recorded' : 'imported'} trips. Choose All trips to see everything.`}
              />
            ) : null}
          </View>
        }
        ListFooterComponent={
          <View style={styles.listFooter}>
            <DevelopmentCsvImport
              onImported={async (trip) => {
                if (trip.driverProfileId !== profile.id)
                  throw Error('The selected driver changed.');
                await load(true);
              }}
            />
          </View>
        }
      />
    </ScreenSafeArea>
  );
}

function TripSeparator() {
  return <View style={styles.tripSeparator} />;
}

const tripIcons = {
  'Morning drive': {
    background: '#FFF1DD',
    ink: '#985019',
    path: 'M3 18h18M7 15a5 5 0 0 1 10 0M12 3v3M4.9 8.9l2 2m12.2-2-2 2',
  },
  'Afternoon drive': {
    background: '#FFF4D2',
    ink: '#8B5908',
    path: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  },
  'Evening drive': {
    background: '#ECEAFF',
    ink: '#54459A',
    path: 'M20.4 15.3A8.4 8.4 0 0 1 8.7 3.6 8.7 8.7 0 1 0 20.4 15.3ZM16 4v4m-2-2h4',
  },
} as const;

const defaultTripIcon = {
  background: '#EEF2F7',
  ink: Palette.textSecondary,
  path: 'M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 5h6m-6 4h6m-6 4h3',
};

function TripIcon({ title }: { title: string }) {
  const icon = tripIcons[title as keyof typeof tripIcons] ?? defaultTripIcon;
  return (
    <View style={[styles.rowIcon, { backgroundColor: icon.background }]}>
      <Svg aria-hidden width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path
          d={icon.path}
          stroke={icon.ink}
          strokeWidth={1.65}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

const TripRow = memo(function TripRow({
  row,
  onOpen,
}: {
  row: TripHistoryRow;
  onOpen: (tripId: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onOpen(row.id)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <TripIcon title={row.title} />
      <View style={styles.rowMain}>
        <Text style={styles.rowTitle}>{row.title}</Text>
        <Text style={styles.rowMeta}>
          {row.startedAt
            ? formatShortDate(row.startedAt) + ' at ' + formatTime(row.startedAt)
            : 'Date unavailable'}
        </Text>
        <View style={styles.chips}>
          <Text style={styles.rowMeta}>{formatDuration(row.durationSeconds)}</Text>
          <Text style={styles.chip}>{row.source === 'gps' ? 'Recorded' : 'Imported'}</Text>
        </View>
      </View>
      <View style={styles.score}>
        <Text style={[styles.scoreValue, row.score === null && styles.scoreMissing]}>
          {row.score ?? '--'}
        </Text>
        <Text style={styles.scoreLabel}>Score</Text>
      </View>
      <Text aria-hidden style={styles.arrow}>
        ›
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.canvas },
  content: { padding: 20, paddingBottom: 48, width: '100%', maxWidth: 680, alignSelf: 'center' },
  listHeader: { gap: 16 },
  listFooter: { marginTop: 16 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sharedLink: {
    backgroundColor: Palette.tealSoft,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    minHeight: MinTouchTarget,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  sharedLinkText: { color: Palette.teal, fontSize: 14, fontWeight: '700' },
  title: { fontSize: 32, fontWeight: '700', color: Palette.text },
  filters: { backgroundColor: Palette.surface, borderRadius: Radius.control, padding: 4 },
  filterTrack: { flexDirection: 'row' },
  filterThumb: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: Radius.control - 4,
    backgroundColor: Palette.background,
  },
  filter: {
    flex: 1,
    minHeight: MinTouchTarget - 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.control - 4,
  },
  filterSelected: { backgroundColor: Palette.background },
  filterText: { fontSize: 15, color: Palette.textSecondary },
  filterTextSelected: { color: Palette.text, fontWeight: '700' },
  tripSeparator: { height: 12 },
  groupHeading: {
    marginTop: 16,
    marginBottom: 12,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    color: Palette.textSecondary,
  },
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
  rowMain: { flex: 1, minWidth: 0, gap: 4 },
  arrow: { fontSize: 18, color: Palette.textSecondary },
  rowTitle: { fontSize: 17, fontWeight: '700', color: Palette.text },
  rowMeta: { fontSize: 14, color: Palette.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  chip: {
    fontSize: 12,
    color: Palette.textSecondary,
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  score: { alignItems: 'center', minWidth: 48 },
  scoreValue: { fontSize: 26, fontWeight: '700', color: Palette.teal },
  scoreMissing: { color: Palette.textSecondary },
  scoreLabel: { fontSize: 12, color: Palette.textSecondary },
  exampleSaveNotice: {
    backgroundColor: Palette.amberSoft,
    borderRadius: Radius.card,
    padding: 16,
    gap: 4,
  },
  exampleSaveTitle: { color: Palette.amber, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  exampleSaveMessage: { color: Palette.amber, textAlign: 'center', fontSize: 14, lineHeight: 20 },
});
