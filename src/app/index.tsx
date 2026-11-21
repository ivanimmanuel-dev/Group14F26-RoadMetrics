import StaffActivityEntry from '@/components/staff-activity-entry';
import PendingTripSaves from '@/components/pending-trip-saves';
import SelectedDriverCard from '@/components/selected-driver-card';
import { useOptionalDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import { getCurrentDriverProfile } from '@/lib/auth';
import { createTripRecorder, type RecorderState } from '@/lib/trip-recorder';
import { validateTripQuality } from '@/lib/trip-quality';
import { cloudTrips } from '@/storage/cloud-trips';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

export default function HomeScreen() {
  const selectedProfile = useOptionalDriverProfile();
  const recorder = useRef<ReturnType<typeof createTripRecorder> | null>(null);
  const [state, setState] = useState<RecorderState>({
    phase: 'loading', trip: null, driver: '', message: '',
  });
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    const current = createTripRecorder({
      profile: async () => {
        const current = await getCurrentDriverProfile();
        if (selectedProfile && current.id !== selectedProfile.id) throw new Error('The selected driver changed. Reopen Home.');
        return current;
      },
      permission: async () => (await Location.requestForegroundPermissionsAsync()).granted,
      watch: (reading, error) => Location.watchPositionAsync({
        accuracy: Location.Accuracy.High, timeInterval: 1000, distanceInterval: 0,
      }, reading, error),
      storage: AsyncStorage, save: (trip, owner) => cloudTrips.saveTrip(trip, owner),
      uuid: randomUUID, now: Date.now,
    });
    recorder.current = current;
    const unsubscribe = current.subscribe(() => setState(current.getSnapshot()));
    setState(current.getSnapshot());
    void current.initialize();
    let checking = false;
    async function checkPermission() {
      if (checking || current.getSnapshot().phase !== 'recording') return;
      checking = true;
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (recorder.current === current && !permission.granted) {
          current.interrupt('Location permission was withdrawn. Existing readings were retained.');
        }
      } catch {
        if (recorder.current === current) current.interrupt('Could not verify location permission. Resume to retry.');
      } finally { checking = false; }
    }
    const appState = AppState.addEventListener('change', next => {
      if (next === 'background') current.interrupt('App moved to the background. Resume to collect locations again.');
      if (next === 'active') void checkPermission();
    });
    const permissionTimer = setInterval(() => { void checkPermission(); }, 2000);
    return () => {
      recorder.current = null;
      unsubscribe();
      clearInterval(permissionTimer);
      appState.remove();
      current.dispose();
    };
  }, [selectedProfile]));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { trip, phase } = state;
  const active = trip !== null && trip.endedAt === null;
  const canStart = ['idle', 'saved', 'interrupted'].includes(phase);
  const canEnd = !!trip && ['recording', 'interrupted', 'save-failed'].includes(phase);
  const elapsed = trip?.startedAt
    ? Math.max(0, Math.floor(((trip.endedAt ? Date.parse(trip.endedAt) : now) - Date.parse(trip.startedAt)) / 1000))
    : 0;
  const quality = trip?.endedAt ? validateTripQuality(trip) : null;
  return (
    <ScreenSafeArea style={styles.container}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={styles.title}>RoadMetrics</Text>
        <Text style={styles.subtitle}>Smart Driving Tracker</Text>
        <SelectedDriverCard />
        <StaffActivityEntry />
        <Link href="/trips/progress" style={{ padding: 16, color: '#0f172a', fontWeight: '600' }}>View driving progress</Link>
        <View style={styles.card}>
          <Text style={styles.status}>{{
            loading: 'Preparing recording', idle: 'No active trip', starting: 'Starting GPS...',
            recording: 'Trip in progress', interrupted: 'Recording interrupted',
            saving: 'Saving trip...', saved: 'Trip saved', 'save-failed': 'Save failed',
          }[phase]}</Text>
          <Text style={styles.info}>Driver: {state.driver || 'Loading...'}</Text>
          {trip && <>
            <Text style={styles.info}>Elapsed: {elapsed} seconds</Text>
            <Text style={styles.info}>GPS readings: {trip.samples.length}</Text>
          </>}
          {!!state.message && <Text accessibilityRole="alert">{state.message}</Text>}
          {active && phase === 'interrupted' && <Text>
            No locations are being collected. Resume or end this journey.
          </Text>}
        </View>
        <Pressable accessibilityRole="button"
          style={[styles.button, styles.startButton, !canStart && styles.disabled]}
          onPress={() => { void recorder.current?.start(); }} disabled={!canStart}>
          <Text style={styles.buttonText}>{phase === 'starting' ? 'Starting...' : phase === 'interrupted' ? 'Resume Trip' : 'Start Trip'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button"
          style={[styles.button, styles.stopButton, !canEnd && styles.disabled]}
          onPress={() => { void recorder.current?.end(); }} disabled={!canEnd}>
          <Text style={styles.buttonText}>{phase === 'save-failed' ? 'Retry Save' : 'End Trip'}</Text>
        </Pressable>
        {phase === 'loading' && !!state.message && <Pressable accessibilityRole="button"
          onPress={() => { void recorder.current?.initialize(); }}><Text>Retry preparing recording</Text></Pressable>}
        {quality && <View style={styles.card}>
          <Text style={styles.summaryTitle}>Last Trip Summary</Text>
          <Text>Duration: {elapsed} seconds</Text>
          <Text>Readings: {trip?.samples.length}</Text>
          <Text>Route coverage: {quality.coverage === null ? 'Unavailable' : Math.round(quality.coverage * 100) + '%'}</Text>
          <Text>Unusable intervals: {quality.gaps.length}</Text>
          <Text>Interruptions: {trip?.interruptions?.length ?? 0}</Text>
        </View>}
        <PendingTripSaves onSynced={tripIds => recorder.current?.confirmSaved(tripIds)} />
      </ScrollView>
    </ScreenSafeArea>
  );
}
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    padding: 24,
  },
  title: {
    fontSize: 34,
    fontWeight: 'bold',
    textAlign: 'center',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 16,
    textAlign: 'center',
    color: '#64748b',
    marginBottom: 35,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 24,
    marginBottom: 24,
    gap: 8,
  },
  status: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  info: {
    fontSize: 15,
    textAlign: 'center',
  },
  button: {
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  startButton: {
    backgroundColor: '#16a34a',
  },
  stopButton: {
    backgroundColor: '#dc2626',
  },
  disabled: {
    opacity: 0.4,
  },
  buttonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },
});

