import { StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { Palette, Radius } from '@/constants/palette';

function initials(name: string) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word.charAt(0));
  return letters.join('').toUpperCase() || '?';
}

export default function SelectedDriverCard() {
  const profile = useSelectedDriverProfile();

  return (
    <View style={styles.card}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(profile.display_name)}</Text>
      </View>
      <Link href="/trips/profiles" accessibilityRole="button" style={{ padding: 12, color: Palette.teal }}>Manage drivers</Link>
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>{profile.display_name}</Text>
        <Text style={styles.label}>Selected driver</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    marginBottom: 24,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: Palette.navyText, fontSize: 15, fontWeight: '700' },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '600', color: Palette.text },
  label: { fontSize: 13, color: Palette.textSecondary },
});
