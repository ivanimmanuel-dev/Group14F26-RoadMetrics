import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useOptionalDriverProfile } from '@/components/driver-profile-context';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { cloudTrips } from '@/storage/cloud-trips';
import type { DriverProfile } from '@/lib/auth';
import type { Trip } from '@/types/trip';

export default function DeleteTripControl({ trip, onDeleted }: { trip: Trip; onDeleted(): void }) {
  const profile = useOptionalDriverProfile();
  if (!profile || profile.id !== trip.driverProfileId || trip.status !== 'saved') return null;
  return (
    <OwnedTripDeletion
      key={`${profile.account_id}:${profile.id}:${trip.id}`}
      trip={trip}
      profile={profile}
      onDeleted={onDeleted}
    />
  );
}
function OwnedTripDeletion({
  trip,
  profile,
  onDeleted,
}: {
  trip: Trip;
  profile: DriverProfile;
  onDeleted(): void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function remove() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await cloudTrips.deleteTrip(profile.id, trip.id, profile.account_id);
      if (active.current) onDeleted();
    } catch (failure) {
      if (active.current)
        setError(
          failure instanceof Error ? failure.message : 'The trip could not be deleted. Try again.',
        );
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  if (!confirming) {
    return (
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.button, styles.dangerButton, pressed && styles.pressed]}
        onPress={() => setConfirming(true)}
      >
        <Text style={styles.dangerLabel}>Delete trip</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.confirmation}>
      <Text accessibilityRole="header" style={styles.title}>
        Delete this trip?
      </Text>
      <Text style={styles.message}>
        This permanently removes the trip, its readings and driving analysis.
      </Text>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={({ pressed }) => [
            styles.button,
            styles.confirmButton,
            styles.cancelButton,
            busy && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={() => {
            setConfirming(false);
            setError('');
          }}
        >
          <Text style={styles.cancelLabel}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={({ pressed }) => [
            styles.button,
            styles.confirmButton,
            styles.dangerButton,
            busy && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={() => void remove()}
        >
          <Text style={styles.dangerLabel}>
            {busy ? 'Deleting trip…' : error ? 'Retry deletion' : 'Confirm deletion'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  confirmation: { backgroundColor: Palette.dangerSoft, borderRadius: 18, padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: Palette.text, textAlign: 'center' },
  message: { color: Palette.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  error: { color: Palette.danger, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: {
    minHeight: MinTouchTarget,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
  },
  confirmButton: { flexBasis: 124, flexGrow: 1 },
  dangerButton: { backgroundColor: Palette.danger },
  cancelButton: {
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  cancelLabel: { color: Palette.text, fontWeight: '700', textAlign: 'center' },
  dangerLabel: { color: Palette.navyText, fontWeight: '700', textAlign: 'center' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
});
