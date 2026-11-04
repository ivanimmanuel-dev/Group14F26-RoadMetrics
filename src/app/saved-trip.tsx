import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { statisticsExampleTrip } from '@/fixtures/trips';
import { useTheme } from '@/hooks/use-theme';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import { loadTripWithStatistics } from '@/lib/trip-statistics';
import { localTrips } from '@/storage/local-trips';

type Result = Awaited<ReturnType<typeof loadTripWithStatistics>>;
type ScreenState = { kind: 'loading' | 'empty' } | { kind: 'error'; message: string } | { kind: 'ready'; result: Result };

function displayTime(value: string | null): string {
  if (value === null || !Number.isFinite(Date.parse(value))) return 'Unavailable';
  return new Date(value).toLocaleString();
}

export default function SavedTripScreen() {
  const params = useLocalSearchParams<{ tripId?: string; driverProfileId?: string }>();
  const tripId = params.tripId ?? statisticsExampleTrip.id;
  const profileId = params.driverProfileId ?? statisticsExampleTrip.driverProfileId;
  return <SavedTripDetails key={`${profileId}:${tripId}`} tripId={tripId} profileId={profileId} />;
}

function SavedTripDetails({ tripId, profileId }: { tripId: string; profileId: string }) {
  const colors = useTheme();
  const isExample = tripId === statisticsExampleTrip.id && profileId === statisticsExampleTrip.driverProfileId;
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const readTrip = useCallback(() => loadTripWithStatistics(localTrips.getTrip, profileId, tripId), [profileId, tripId]);

  useEffect(() => {
    let active = true;
    readTrip().then(result => {
      if (active) setState({ kind: 'ready', result });
    }).catch(error => {
      if (active) setState(error instanceof SavedTripNotFoundError
        ? { kind: 'empty' }
        : { kind: 'error', message: 'The saved trip could not be loaded. Please try again.' });
    });
    return () => { active = false; };
  }, [readTrip, attempt]);

  async function saveExample() {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await localTrips.saveTrip(statisticsExampleTrip);
      setState({ kind: 'loading' });
      setAttempt(value => value + 1);
    } catch {
      setSaveError('The example trip could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScreenSafeArea style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>ROADMETRICS / TRIPS</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Trip details</Text>
        <Text style={[styles.intro, { color: colors.textSecondary }]}>Review the timing and speed readings from a saved journey.</Text>

        {state.kind === 'loading' ? <ActivityIndicator accessibilityLabel="Loading saved trip" color="#0f766e" /> : null}
        {state.kind === 'empty' ? (
          <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.heading, { color: colors.text }]}>No trip saved yet</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{isExample
              ? 'Save an example trip to try the statistics screen. Its data stays on this device and will be available when you reopen the app.'
              : 'This trip is not available on this device.'}</Text>
            {isExample ? <Pressable accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving} onPress={saveExample} style={[styles.button, saving && styles.disabled]}>
              <Text style={styles.buttonText}>{saving ? 'Savingâ€¦' : 'Save example trip'}</Text>
            </Pressable> : null}
            {saveError ? <Text accessibilityRole="alert" style={[styles.body, { color: colors.text }]}>{saveError}</Text> : null}
          </View>
        ) : null}
        {state.kind === 'error' ? <Text accessibilityRole="alert" style={[styles.body, { color: colors.text }]}>{state.message}</Text> : null}
        {state.kind === 'ready' ? (
          <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.heading, { color: colors.text }]}>{isExample ? 'Example trip' : 'Saved trip'}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>Saved on this device</Text>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Duration</Text>
                <Text style={[styles.value, { color: colors.text }]}>{state.result.statistics.durationSeconds === null ? 'Unavailable' : `${state.result.statistics.durationSeconds.toLocaleString()} s`}</Text>
              </View>
              <View style={styles.metric}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Maximum speed</Text>
                <Text style={[styles.value, { color: colors.text }]}>{state.result.statistics.maximumSpeedKmh === null ? 'Unavailable' : `${state.result.statistics.maximumSpeedKmh.toLocaleString(undefined, { maximumFractionDigits: 1 })} km/h`}</Text>
              </View>
            </View>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Started</Text>
            <Text style={[styles.body, { color: colors.text }]}>{displayTime(state.result.trip.startedAt)}</Text>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Ended</Text>
            <Text style={[styles.body, { color: colors.text }]}>{displayTime(state.result.trip.endedAt)}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{state.result.trip.samples.length.toLocaleString()} readings</Text>
            {isExample ? <Text style={[styles.body, { color: colors.textSecondary }]}>Example data for checking trip statistics.</Text> : null}
          </View>
        ) : null}
        {state.kind !== 'loading' ? <Pressable accessibilityRole="button" onPress={() => { setState({ kind: 'loading' }); setAttempt(value => value + 1); }} style={styles.reload}>
          <Text style={[styles.reloadText, { color: colors.text }]}>{state.kind === 'error' ? 'Try again' : 'Reload saved trip'}</Text>
        </Pressable> : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 24, paddingTop: 96, paddingBottom: 100, gap: 20, width: '100%', maxWidth: 680, alignSelf: 'center' },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1.5 },
  title: { fontSize: 34, fontWeight: '700' },
  intro: { fontSize: 16, lineHeight: 24 },
  card: { padding: 24, borderRadius: 20, gap: 12 },
  heading: { fontSize: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 23 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 24, paddingVertical: 16 },
  metric: { flexGrow: 1, flexBasis: 180, gap: 8 },
  label: { fontSize: 13, fontWeight: '500' },
  value: { fontSize: 30, fontWeight: '700' },
  button: { backgroundColor: '#0f766e', padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#ffffff', fontWeight: '600', fontSize: 16 },
  disabled: { opacity: 0.5 },
  reload: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  reloadText: { fontSize: 15, textDecorationLine: 'underline' },
});
