import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { EVENT_LABELS, eventCountLabel } from '@/lib/analysis-format';
import { formatTimeWithSeconds } from '@/lib/trip-format';
import type { DrivingEvent, DrivingEventKind, TripAnalysis } from '@/types/driving-analysis';
import { DrivingEventIcon } from './driving-event-icon';

const formatValue = (value: number) => Number(value.toFixed(2)).toString();

export function DrivingEventList({ analysis }: { analysis: TripAnalysis }) {
  const [selectedKind, setSelectedKind] = useState<DrivingEventKind | null>(null);

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>
        Driving events
      </Text>
      {(Object.keys(EVENT_LABELS) as DrivingEventKind[]).map((kind) => {
        const events = analysis.events.filter((event) => event.kind === kind);
        const points =
          analysis.status === 'complete'
            ? (analysis.deductions.find((deduction) => deduction.kind === kind)?.deductedPoints ??
              0)
            : undefined;
        const expanded = selectedKind === kind;
        const color = events.length > 0 ? Palette.amber : Palette.teal;
        const row = (
          <>
            <DrivingEventIcon kind={kind} active={events.length > 0} />
            <View style={styles.rowText}>
              <Text style={styles.title}>{EVENT_LABELS[kind]}</Text>
              <Text style={styles.secondary}>{eventCountLabel(events.length)}</Text>
            </View>
            {points !== undefined ? (
              <Text style={[styles.points, { color }]}>
                {points > 0 ? `−${points} pts` : '0 pts'}
              </Text>
            ) : null}
          </>
        );

        return (
          <View key={kind} style={styles.card}>
            {events.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => setSelectedKind(expanded ? null : kind)}
                style={styles.control}
              >
                {row}
                <Chevron expanded={expanded} />
              </Pressable>
            ) : (
              <View style={styles.control}>
                {row}
                <View style={styles.chevronSpace} />
              </View>
            )}
            {expanded
              ? events.map((event, index) => <EventDetails key={index} event={event} />)
              : null}
          </View>
        );
      })}
    </>
  );
}

function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" aria-hidden>
      <Path
        d={expanded ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'}
        fill="none"
        stroke={Palette.textSecondary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function EventDetails({ event }: { event: DrivingEvent }) {
  const [showReadings, setShowReadings] = useState(false);
  const eventTime = formatTimeWithSeconds(event.startedAt);
  const isSpeedEvent = event.kind === 'speed-threshold';
  const peakLabel = isSpeedEvent
    ? 'Peak speed'
    : event.kind === 'braking'
      ? 'Peak deceleration'
      : 'Peak acceleration';

  return (
    <View style={styles.details}>
      <Text style={styles.eventTime}>{eventTime}</Text>
      <View style={styles.metrics}>
        <View style={styles.metric}>
          <Text style={styles.secondary}>{peakLabel}</Text>
          <Text style={styles.title}>
            {formatValue(event.peakValue)} {event.unit}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.secondary}>Event threshold</Text>
          <Text style={styles.title}>
            {formatValue(event.threshold)} {event.unit}
          </Text>
        </View>
      </View>
      {event.intervals.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showReadings }}
          onPress={() => setShowReadings((value) => !value)}
          style={styles.readingsControl}
        >
          <Text style={styles.link}>{showReadings ? 'Hide readings' : 'Show readings'}</Text>
          <Chevron expanded={showReadings} />
        </Pressable>
      ) : null}
      {showReadings ? (
        <View>
          <View style={styles.readingRow}>
            <Text style={[styles.readingTime, styles.readingHeading]}>Time</Text>
            <Text style={[styles.readingValue, styles.readingHeading]}>Speed (km/h)</Text>
            {isSpeedEvent ? null : (
              <Text
                style={[styles.readingValue, styles.readingAcceleration, styles.readingHeading]}
              >
                Acceleration (m/s²)
              </Text>
            )}
          </View>
          {event.intervals.flatMap((interval, index) => {
            const previous = event.intervals[index - 1];
            const end = (
              <ReadingRow
                key={`${index}-end`}
                time={interval.endedAt}
                speedMps={interval.endSpeedMps}
                acceleration={isSpeedEvent ? undefined : interval.value}
              />
            );
            if (previous?.toSequence === interval.fromSequence) return [end];

            return [
              <ReadingRow
                key={`${index}-start`}
                time={interval.startedAt}
                speedMps={interval.startSpeedMps}
                acceleration={isSpeedEvent ? undefined : null}
              />,
              end,
            ];
          })}
        </View>
      ) : null}
    </View>
  );
}

function ReadingRow({
  time,
  speedMps,
  acceleration,
}: {
  time: string;
  speedMps: number;
  acceleration: number | null | undefined;
}) {
  return (
    <View style={styles.readingRow}>
      <Text style={styles.readingTime}>{formatTimeWithSeconds(time)}</Text>
      <Text style={[styles.readingValue, styles.readingSpeed]}>{formatValue(speedMps * 3.6)}</Text>
      {acceleration === undefined ? null : (
        <Text style={[styles.readingValue, styles.readingAcceleration, styles.readingSpeed]}>
          {acceleration === null ? '—' : formatValue(acceleration)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: Palette.text, marginTop: 6, marginBottom: 2 },
  card: {
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  control: { minHeight: 78, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  chevronSpace: { width: 16 },
  rowText: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '700', color: Palette.text },
  secondary: { fontSize: 13, color: Palette.textSecondary },
  points: { fontSize: 15, fontWeight: '700' },
  eventTime: { fontSize: 13, fontWeight: '600', color: Palette.textSecondary },
  details: { borderTopWidth: 1, borderColor: Palette.border, padding: 12, gap: 10 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: {
    flexGrow: 1,
    flexBasis: 115,
    backgroundColor: Palette.surface,
    padding: 10,
    borderRadius: Radius.control,
    gap: 4,
  },
  readingsControl: {
    minHeight: MinTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  link: { fontSize: 14, fontWeight: '700', color: Palette.teal },
  readingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    borderTopWidth: 1,
    borderColor: Palette.border,
    paddingVertical: 10,
  },
  readingTime: {
    flex: 1.6,
    fontSize: 13,
    color: Palette.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  readingValue: { flex: 1.7, fontSize: 13, color: Palette.textSecondary, textAlign: 'right' },
  readingAcceleration: { flex: 2.4 },
  readingHeading: { fontSize: 12 },
  readingSpeed: { fontWeight: '700', color: Palette.text, fontVariant: ['tabular-nums'] },
});
