import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useOptionalDriverProfile } from '@/components/driver-profile-context';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { formatLongDate, formatTime } from '@/lib/trip-format';
import { cloudTrips } from '@/storage/cloud-trips';
import type { DriverProfile } from '@/lib/auth';
import type { Trip } from '@/types/trip';

export default function DeleteTripControl({ trip, onDeleted }: { trip: Trip; onDeleted(): void }) {
  const profile = useOptionalDriverProfile();
  if (!profile || profile.id !== trip.driverProfileId || trip.status !== 'saved') return null;
  return <OwnedTripDeletion key={`${profile.account_id}:${profile.id}:${trip.id}`}
    trip={trip} profile={profile} onDeleted={onDeleted} />;
}
function OwnedTripDeletion({ trip, profile, onDeleted }: { trip: Trip; profile: DriverProfile; onDeleted(): void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false), active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function remove() {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try {
      await cloudTrips.deleteTrip(profile.id, trip.id, profile.account_id);
      if (active.current) onDeleted();
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'The trip could not be deleted. Try again.');
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  const date = trip.startedAt ? `${formatLongDate(trip.startedAt)} at ${formatTime(trip.startedAt)}` : 'Date unavailable';
  return <View style={styles.card}>
    {!confirming ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => setConfirming(true)}>
      <Text style={styles.danger}>Delete trip</Text>
    </Pressable> : <>
      <Text accessibilityRole="header" style={styles.title}>Delete this trip?</Text>
      <Text style={styles.text}>Driver: {profile.display_name}</Text>
      <Text style={styles.text}>{date}</Text>
      <Text style={styles.text}>This permanently removes this trip, its readings and driving analysis. This cannot be undone.</Text>
      {!!error && <Text accessibilityRole="alert" style={styles.danger}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={() => void remove()}>
        <Text style={styles.danger}>{busy ? 'Deleting trip…' : error ? 'Retry deletion' : 'Confirm deletion'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} style={styles.button}
        onPress={() => { setConfirming(false); setError(''); }}><Text style={styles.text}>Cancel</Text></Pressable>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: Palette.text },
  text: { color: Palette.text }, danger: { color: Palette.danger },
  button: { minHeight: MinTouchTarget, padding: 12, justifyContent: 'center', borderWidth: 1,
    borderColor: Palette.border, borderRadius: Radius.control },
});
