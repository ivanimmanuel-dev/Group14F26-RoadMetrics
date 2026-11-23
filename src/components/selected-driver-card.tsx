import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import Svg, { Path } from 'react-native-svg';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { Palette } from '@/constants/palette';

function initials(name: string) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0));
  return letters.join('').toUpperCase() || '?';
}

export default function SelectedDriverCard({ compact = false }: { compact?: boolean }) {
  const profile = useSelectedDriverProfile();

  return (
    <Link href="/profile" asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Selected driver: ${profile.display_name}. Manage drivers.`}
        style={StyleSheet.flatten([styles.card, compact && styles.compactCard])}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText} maxFontSizeMultiplier={1.4}>
            {initials(profile.display_name)}
          </Text>
        </View>
        <View style={styles.text}>
          <Text style={styles.name}>{profile.display_name}</Text>
          <Text style={styles.label}>Selected driver</Text>
        </View>
        <Svg aria-hidden={true} width={19} height={19} viewBox="0 0 24 24" fill="none">
          <Path
            d="m9 6 6 6-6 6"
            stroke={Palette.textSecondary}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  compactCard: { padding: 10 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: Palette.navy, fontSize: 15, fontWeight: '700' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, fontWeight: '700', color: Palette.text },
  label: { fontSize: 13, color: Palette.textSecondary },
});
