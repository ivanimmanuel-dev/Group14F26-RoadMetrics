import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { panelStyles as ui } from '@/components/panel-styles';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import ScoreRing from '@/components/trips/score-ring';
import { DrivingEventIcon } from '@/components/trips/driving-event-icon';
import { FadePressable } from '@/components/trips/fade-pressable';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { EVENT_LABELS, eventCountLabel } from '@/lib/analysis-format';
import {
  progressPeriods,
  type calculateDrivingProgress,
  type ProgressDates,
} from '@/lib/driving-progress';
import { formatLongDate } from '@/lib/trip-format';
import { invalidateReadCache } from '@/lib/read-cache';
import { loadOwnedDriverProgress } from '@/storage/cloud-driving-progress';
import type { DrivingEventKind } from '@/types/driving-analysis';

type Progress = ReturnType<typeof calculateDrivingProgress>;
type Period = Progress['selected'];
type Range = 7 | 30 | 'custom';

const ranges = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 'custom', label: 'Custom' },
] as const;

function recentDates(days: number): ProgressDates {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)!.value;
  const endDate = `${part('year')}-${part('month')}-${part('day')}`;
  const start = new Date(`${endDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { startDate: start.toISOString().slice(0, 10), endDate };
}

export default function DrivingProgressScreen() {
  const profile = useSelectedDriverProfile();
  const [dates, setDates] = useState(() => recentDates(7));
  const [range, setRange] = useState<Range>(7);
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState(dates);
  const [validation, setValidation] = useState('');

  function selectRange(next: Range) {
    setValidation('');
    if (next === 'custom') {
      setDraft(dates);
      setCustomOpen(!customOpen);
      return;
    }

    Keyboard.dismiss();
    setCustomOpen(false);
    setRange(next);
    if (next !== range) setDates(recentDates(next));
  }

  function applyDates() {
    try {
      progressPeriods(draft);
      Keyboard.dismiss();
      setValidation('');
      setRange('custom');
      setCustomOpen(false);
      setDates({ ...draft });
    } catch (error) {
      setValidation(error instanceof Error ? error.message : 'Check the selected dates.');
    }
  }

  return (
    <ScreenSafeArea edges={['top', 'left', 'right']} style={[ui.screen, ui.tabBackground]}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <View style={ui.header}>
          <Text accessibilityRole="header" style={ui.title}>
            Driving progress
          </Text>
        </View>
        <View accessibilityRole="tablist" style={styles.ranges}>
          {ranges.map((option) => {
            const selected = option.value === (customOpen ? 'custom' : range);
            return (
              <FadePressable
                key={option.value}
                role="tab"
                aria-selected={selected}
                style={[styles.range, selected && styles.selectedRange]}
                onPress={() => selectRange(option.value)}
              >
                <Text style={[styles.rangeText, selected && styles.selectedRangeText]}>
                  {option.label}
                </Text>
              </FadePressable>
            );
          })}
        </View>
        {customOpen && (
          <View style={ui.card}>
            <View style={styles.dateFields}>
              <View style={styles.dateField}>
                <Text style={ui.label}>Start date</Text>
                <TextInput
                  accessibilityLabel="Progress start date"
                  value={draft.startDate}
                  autoCapitalize="none"
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Palette.textSecondary}
                  style={ui.input}
                  onChangeText={(startDate) => setDraft((value) => ({ ...value, startDate }))}
                  returnKeyType="done"
                  onSubmitEditing={applyDates}
                />
              </View>
              <View style={styles.dateField}>
                <Text style={ui.label}>End date</Text>
                <TextInput
                  accessibilityLabel="Progress end date"
                  value={draft.endDate}
                  autoCapitalize="none"
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Palette.textSecondary}
                  style={ui.input}
                  onChangeText={(endDate) => setDraft((value) => ({ ...value, endDate }))}
                  returnKeyType="done"
                  onSubmitEditing={applyDates}
                />
              </View>
            </View>
            {!!validation && (
              <Text accessibilityRole="alert" style={ui.error}>
                {validation}
              </Text>
            )}
            <FadePressable accessibilityRole="button" style={ui.primary} onPress={applyDates}>
              <Text style={ui.primaryText}>Apply dates</Text>
            </FadePressable>
          </View>
        )}
        <DriverProgress
          key={`${profile.account_id}:${profile.id}:${dates.startDate}:${dates.endDate}`}
          driverId={profile.id}
          dates={dates}
        />
      </ScrollView>
    </ScreenSafeArea>
  );
}

function DriverProgress({ driverId, dates }: { driverId: string; dates: ProgressDates }) {
  const [result, setResult] = useState<Progress | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const refresh = useCallback(() => {
    const generation = ++request.current;
    setLoading(true);
    setMessage('');
    loadOwnedDriverProgress(driverId, dates)
      .then((value) => {
        if (generation === request.current) setResult(value);
      })
      .catch((error) => {
        if (generation === request.current)
          setMessage(error instanceof Error ? error.message : 'Progress could not load.');
      })
      .finally(() => {
        if (generation === request.current) setLoading(false);
      });
    return () => {
      request.current++;
    };
  }, [driverId, dates]);
  useFocusEffect(refresh);
  if (loading && !result) return <LoadingMessage label="Loading progress" />;
  if (message && !result)
    return (
      <StateMessage
        title="Could not load progress"
        message={message}
        isError
        centered
        actionLabel="Retry progress"
        onAction={() => {
          refresh();
        }}
      />
    );
  if (!result) return null;

  return (
    <>
      {!!message && (
        <Text accessibilityRole="alert" style={ui.error}>
          {message}
        </Text>
      )}
      <ProgressDashboard
        result={result}
        refreshing={loading}
        onRefresh={() => {
          invalidateReadCache();
          refresh();
        }}
      />
    </>
  );
}

function dateLabel(date: string) {
  return formatLongDate(`${date}T00:00:00Z`, { timeZone: 'UTC' });
}

function formatRange(period: Period) {
  const start = dateLabel(period.startDate);
  return period.startDate === period.endDate ? start : `${start} – ${dateLabel(period.endDate)}`;
}

function drivingTime(period: Period) {
  if (period.realTripCount <= period.unknownDurationTripCount) return '—';
  const minutes = Math.round(period.recordedDurationSeconds / 60);
  return `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

function ProgressDashboard({
  result,
  onRefresh,
  refreshing,
}: {
  result: Progress;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const { selected, averageScoreChange: change } = result;
  const roundedChange = change === null ? null : Number(change.toFixed(1));
  const scoreUnavailable: Record<string, string> = {
    empty: 'No trips in this period.',
    'examples-only': 'This period only has test trips.',
    'no-scored-trips': 'No scored trips in this period.',
  };
  const events = selected.eventCounts;
  const metrics = [
    { label: 'Trips driven', value: selected.realTripCount },
    { label: 'Trips scored', value: selected.scoredTripCount },
    { label: 'Driving time', value: drivingTime(selected) },
  ];

  return (
    <>
      <View style={styles.scoreCard}>
        <View style={styles.scoreHeading}>
          <Text style={ui.body}>{formatRange(selected)}</Text>
        </View>
        <ScoreRing
          score={selected.averageScore === null ? null : Number(selected.averageScore.toFixed(1))}
          maximum={100}
          caption="AVERAGE SCORE"
        />
        {roundedChange !== null ? (
          <View style={[styles.changePill, roundedChange < 0 && styles.lowerPill]}>
            <Text style={[styles.changeText, roundedChange < 0 && styles.lowerText]}>
              {roundedChange === 0
                ? 'Unchanged'
                : `${roundedChange > 0 ? '↑' : '↓'} ${Math.abs(roundedChange)} ${Math.abs(roundedChange) === 1 ? 'point' : 'points'}`}
            </Text>
          </View>
        ) : (
          selected.status !== 'available' && (
            <Text style={ui.body}>{scoreUnavailable[selected.status]}</Text>
          )
        )}
      </View>

      <View style={styles.metrics}>
        {metrics.map((metric) => (
          <View key={metric.label} style={styles.metric}>
            <Text
              style={styles.metricValue}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              numberOfLines={1}
            >
              {metric.value}
            </Text>
            <Text style={styles.metricLabel}>{metric.label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.eventSection}>
        <Text accessibilityRole="header" style={ui.section}>
          Driving events
        </Text>
        {events ? (
          (Object.keys(EVENT_LABELS) as DrivingEventKind[]).map((kind) => (
            <View key={kind} style={[ui.card, styles.eventRow]}>
              <DrivingEventIcon kind={kind} active={events[kind] > 0} />
              <Text style={[ui.label, styles.eventName]}>{EVENT_LABELS[kind]}</Text>
              <Text style={[styles.eventCount, events[kind] > 0 && styles.lowerText]}>
                {eventCountLabel(events[kind])}
              </Text>
            </View>
          ))
        ) : (
          <View style={ui.card}>
            <Text style={ui.body}>Driving events will appear after a trip has been analyzed.</Text>
          </View>
        )}
      </View>

      <FadePressable
        accessibilityRole="button"
        disabled={refreshing}
        style={[ui.primary, refreshing && ui.disabled]}
        onPress={onRefresh}
      >
        <Text style={ui.primaryText}>{refreshing ? 'Refreshing…' : 'Refresh progress'}</Text>
      </FadePressable>
    </>
  );
}

const styles = StyleSheet.create({
  ranges: {
    flexDirection: 'row',
    gap: 3,
    backgroundColor: Palette.surface,
    padding: 4,
    borderRadius: Radius.control,
  },
  range: {
    flex: 1,
    minHeight: MinTouchTarget - 6,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderRadius: Radius.control - 4,
  },
  selectedRange: { backgroundColor: Palette.background },
  rangeText: { fontSize: 14, color: Palette.textSecondary, textAlign: 'center' },
  selectedRangeText: { color: Palette.teal, fontWeight: '700' },
  dateFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  dateField: { flex: 1, minWidth: 115, gap: 6 },
  scoreCard: { alignItems: 'center', gap: 16, paddingVertical: 8 },
  scoreHeading: { alignItems: 'center', gap: 5 },
  changePill: {
    alignSelf: 'center',
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: Palette.background,
  },
  lowerPill: { backgroundColor: Palette.amberSoft },
  changeText: { color: Palette.teal, fontSize: 13, fontWeight: '700' },
  lowerText: { color: Palette.amber },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: {
    flexGrow: 1,
    flexBasis: 90,
    minWidth: 0,
    minHeight: 82,
    padding: 8,
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.card,
    backgroundColor: Palette.surface,
  },
  metricLabel: { color: Palette.textSecondary, fontSize: 12, textAlign: 'center' },
  metricValue: {
    color: Palette.navy,
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  eventSection: { gap: 9 },
  eventRow: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  eventName: { flex: 1, minWidth: 0 },
  eventCount: { color: Palette.teal, fontSize: 13, fontWeight: '700' },
});
