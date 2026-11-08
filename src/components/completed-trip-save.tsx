import { useEffect, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { Text, View } from 'react-native';
import { cachedDriverProfile } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { cloudTrips } from '@/storage/cloud-trips';

export default function CompletedTripSave({ trip }: {
  trip: { start: number; end: number } | null;
}) {
  const [id] = useState(() => randomUUID());
  const [message, setMessage] = useState('Saving trip...');
  const start = trip?.start;
  const end = trip?.end;
  useEffect(() => {
    if (start === undefined || end === undefined) return;
    let active = true;
    async function save() {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      const profile = cachedDriverProfile;
      if (!data.session || !profile || profile.account_id !== data.session.user.id) {
        throw new Error('Your driver profile is unavailable. Please sign in again.');
      }
      await cloudTrips.saveTrip({
        id, driverProfileId: profile.id,
        startedAt: new Date(start!).toISOString(),
        endedAt: new Date(end!).toISOString(),
        source: 'gps', status: 'saved', samples: [],
      });
    }
    save().then(() => {
      if (active) setMessage('Trip saved. Open Trips to review it.');
    }).catch(error => {
      if (active) setMessage(
        'Save did not finish. Check pending saves below. ' +
        (error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)),
      );
    });
    return () => { active = false; };
  }, [start, end, id]);
  if (!trip) return null;
  return <View style={{ padding: 12, gap: 6 }}>
    <Text accessibilityRole="alert" style={{ color: '#111' }}>{message}</Text>
    <Text style={{ color: '#555' }}>Timer-only trip: no GPS readings were collected.</Text>
  </View>;
}
