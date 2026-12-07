import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { Palette, Radius, MinTouchTarget } from '@/constants/palette';
import { getCurrentDriverProfile, type DriverProfile } from '@/lib/auth';
import { createCsvTestTripLoader } from '@/lib/csv-test-trip-loader';
import { cloudTrips } from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';

type Props = { onImported?: (trip: Trip) => void | Promise<void> };
export default function SampleTripImport(props: Props) {
  return <SelectedSampleImport {...props} />;
}
function SelectedSampleImport(props: Props) {
  const profile = useSelectedDriverProfile();
  return <Importer key={`${profile.account_id}:${profile.id}`} profile={profile} {...props} />;
}
function Importer({ profile, onImported }: Props & { profile: DriverProfile }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const starting = useRef(false);
  const loader = useRef<ReturnType<typeof createCsvTestTripLoader> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function importTrip() {
    if (starting.current) return;
    starting.current = true;
    loader.current ??= createCsvTestTripLoader({
      storage: AsyncStorage,
      uuid: randomUUID,
      profile: async () => {
        if (!alive.current)
          throw Error(
            'The selected driver changed or the importer closed. Import again for the current driver.',
          );
        const current = await getCurrentDriverProfile();
        if (!alive.current)
          throw Error(
            'The selected driver changed or the importer closed. Import again for the current driver.',
          );
        if (current.account_id !== profile.account_id)
          throw Error('Sign in to the account that owns the selected driver.');
        // The save service checks ownership of the selected profile.
        return { id: profile.id, accountId: profile.account_id };
      },
      saveTrip: (trip, owner) => cloudTrips.saveTrip(trip, owner),
    });
    setBusy(true);
    setMessage('');
    setFailed(false);
    try {
      const trip = await loader.current.load();
      if (!alive.current) return;
      setMessage('Sample trip saved. Find it under Imported.');
      try {
        await onImported?.(trip);
      } catch {
        if (alive.current) setMessage('Sample trip saved.\nPull to refresh your history.');
      }
    } catch {
      if (alive.current) {
        setFailed(true);
        setMessage('The sample trip could not be saved.\nPlease try again.');
      }
    } finally {
      starting.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>
        Try a sample trip
      </Text>
      <Text style={styles.body}>
        Explore a sample route and score without recording a trip. It will appear under Imported.
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => {
          void importTrip();
        }}
        style={[styles.button, busy && styles.disabled]}
      >
        <Text style={styles.buttonText}>{busy ? 'Loading...' : 'Load sample trip'}</Text>
      </Pressable>
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={[styles.body, styles.centeredNotice, failed && styles.errorNotice]}
        >
          {message}
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: { padding: 16, gap: 10, backgroundColor: Palette.surface, borderRadius: Radius.card },
  heading: { fontSize: 17, fontWeight: '600', color: Palette.text },
  body: { fontSize: 14, lineHeight: 20, color: Palette.textSecondary },
  centeredNotice: { textAlign: 'center' },
  errorNotice: {
    color: Palette.amber,
    backgroundColor: Palette.amberSoft,
    padding: 12,
    borderRadius: Radius.control,
  },
  button: {
    minHeight: MinTouchTarget,
    backgroundColor: Palette.navy,
    borderRadius: Radius.control,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '600', color: Palette.navyText },
  disabled: { opacity: 0.5 },
});
