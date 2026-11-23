import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { panelStyles as ui } from '@/components/panel-styles';
import { Palette, Radius } from '@/constants/palette';
import { listPendingTrips, retryPendingTrips, subscribePending } from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';

function errorText(error: unknown): string {
  return error && typeof error === 'object' && 'message' in error
    ? String(error.message)
    : String(error);
}

export default function PendingTripSaves({
  onSynced,
}: {
  onSynced?: (tripIds: readonly string[]) => void | Promise<void>;
}) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => {
      listPendingTrips()
        .then((value) => {
          if (active) setTrips(value);
        })
        .catch((error) => {
          if (active) setMessage(errorText(error));
        });
    };
    load();
    const unsubscribe = subscribePending(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function retry() {
    setBusy(true);
    setMessage('');
    try {
      const before = await listPendingTrips();
      const result = await retryPendingTrips();
      const remaining = await listPendingTrips();
      const remainingIds = new Set(remaining.map((trip) => trip.id));
      const savedIds = before
        .filter((trip) => !remainingIds.has(trip.id) && !result.deletedIds?.includes(trip.id))
        .map((trip) => trip.id);
      setTrips(remaining);
      if (savedIds.length) await onSynced?.(savedIds);
      setMessage(
        result.failed
          ? 'Check your connection and retry.'
          : result.deletedIds?.length
            ? 'Trips deleted on another device were removed from pending saves.'
            : 'Pending trips saved.',
      );
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  const count = trips.length;
  if (!count && !message) return null;
  return (
    <View style={styles.card}>
      {count > 0 && (
        <Text style={styles.heading}>
          {count} {count === 1 ? 'trip' : 'trips'} waiting to save
        </Text>
      )}
      {!!message && (
        <Text accessibilityRole="alert" style={styles.message}>
          {message}
        </Text>
      )}
      {count > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={retry}
          style={({ pressed }) => [ui.primary, busy && ui.disabled, pressed && styles.pressed]}
        >
          <Text style={ui.primaryText}>{busy ? 'Retrying…' : 'Retry pending saves'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12, backgroundColor: Palette.amberSoft, borderRadius: Radius.card },
  heading: { color: Palette.amber, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  message: { color: Palette.amber, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.85 },
});
