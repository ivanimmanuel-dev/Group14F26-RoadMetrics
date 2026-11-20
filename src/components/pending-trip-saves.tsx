import { useEffect, useState } from 'react';
import { Button, Text, View } from 'react-native';
import {
  listPendingTrips, retryPendingTrips, subscribePending,
} from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';

function errorText(error: unknown): string {
  return error && typeof error === 'object' && 'message' in error
    ? String(error.message) : String(error);
}

export default function PendingTripSaves({ onSynced }: { onSynced?: (tripIds: readonly string[]) => void | Promise<void> }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => {
      listPendingTrips().then(value => { if (active) setTrips(value); })
        .catch(error => { if (active) setMessage(errorText(error)); });
    };
    load();
    const unsubscribe = subscribePending(load);
    return () => { active = false; unsubscribe(); };
  }, []);

  async function retry() {
    setBusy(true);
    setMessage('');
    try {
      const before = await listPendingTrips();
      const result = await retryPendingTrips();
      const remaining = await listPendingTrips();
      const remainingIds = new Set(remaining.map(trip => trip.id));
      const savedIds = before.filter(trip => !remainingIds.has(trip.id) && !result.deletedIds?.includes(trip.id)).map(trip => trip.id);
      setTrips(remaining);
      if (savedIds.length) await onSynced?.(savedIds);
      setMessage(result.failed
        ? `${result.failed} trip(s) still pending. Check your connection and retry.`
        : result.deletedIds?.length
          ? 'Trips deleted on another device were removed from pending saves.'
          : 'Pending trips saved.');
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  if (!trips.length && !message) return null;
  return (
    <View style={{ padding: 16, gap: 10, backgroundColor: '#fff4d6', borderRadius: 12 }}>
      {!!trips.length && <Text style={{ color: '#503800' }}>
        {trips.length} trip(s) waiting to save. Your drafts are stored on this device.
      </Text>}
      {!!message && <Text accessibilityRole="alert" style={{ color: '#503800' }}>{message}</Text>}
      {!!trips.length && <Button title={busy ? 'Retrying...' : 'Retry pending saves'} disabled={busy} onPress={retry} />}
    </View>
  );
}
