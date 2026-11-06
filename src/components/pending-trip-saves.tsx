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

export default function PendingTripSaves({ onSynced }: { onSynced?: () => void }) {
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
      const result = await retryPendingTrips();
      setMessage(result.failed
        ? `${result.failed} trip(s) still pending. Check your connection and retry.`
        : 'Pending trips saved.');
      setTrips(await listPendingTrips());
      onSynced?.();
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
