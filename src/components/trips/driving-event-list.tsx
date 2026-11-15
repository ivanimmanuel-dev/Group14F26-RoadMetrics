import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { EVENT_LABELS } from '@/lib/analysis-format';
import { formatTimeWithSeconds } from '@/lib/trip-format';
import type { DrivingEvent } from '@/types/driving-analysis';

const formatValue = (value: number) => Number(value.toFixed(2)).toString();

export function DrivingEventList({ events }: { events: readonly DrivingEvent[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  return (
    <>
      <Text accessibilityRole="header" style={styles.heading}>Driving events</Text>
      {events.length === 0 ? <Text style={styles.secondary}>No driving events were detected.</Text> : null}
      {events.map((event, index) => {
        const expanded = index === selectedIndex;
        return (
          <View key={index} style={styles.card}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setSelectedIndex(expanded ? null : index)}
              style={styles.control}>
              <Text style={styles.title}>{EVENT_LABELS[event.kind]}</Text>
              <Text style={styles.secondary}>
                {formatTimeWithSeconds(event.startedAt)} · {expanded ? 'Hide details' : 'View details'}
              </Text>
            </Pressable>
            {expanded ? (
              <View style={styles.details}>
                <Text style={styles.secondary}>
                  {formatTimeWithSeconds(event.startedAt)} to {formatTimeWithSeconds(event.endedAt)}
                </Text>
                <Text style={styles.secondary}>Peak reading {formatValue(event.peakValue)} {event.unit}</Text>
                <Text style={styles.secondary}>Threshold {formatValue(event.threshold)} {event.unit}</Text>
                <Text style={styles.secondary}>Scoring rules {event.ruleVersion}</Text>
                <Text accessibilityRole="header" style={styles.title}>Supporting readings</Text>
                {event.intervals.map(interval => (
                  <View key={interval.fromSequence} style={styles.interval}>
                    <Text style={styles.secondary}>Readings #{interval.fromSequence} to #{interval.toSequence}</Text>
                    <Text style={styles.secondary}>
                      {formatTimeWithSeconds(interval.startedAt)} to {formatTimeWithSeconds(interval.endedAt)}
                    </Text>
                    <Text style={styles.secondary}>
                      Speed {formatValue(interval.startSpeedMps)} to {formatValue(interval.endSpeedMps)} m/s
                    </Text>
                    <Text style={styles.secondary}>Measured value {formatValue(interval.value)} {event.unit}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: Palette.text, marginTop: 8 },
  card: { borderRadius: Radius.card, borderWidth: 1, borderColor: Palette.border, backgroundColor: Palette.surface },
  control: { minHeight: MinTouchTarget, padding: 16, gap: 4 },
  title: { fontSize: 16, fontWeight: '600', color: Palette.text },
  secondary: { fontSize: 14, color: Palette.textSecondary },
  details: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  interval: { borderTopWidth: 1, borderColor: Palette.border, paddingTop: 8, gap: 4 },
});
