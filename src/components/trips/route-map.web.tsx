import { StyleSheet, Text, View } from 'react-native';

import { Palette, Radius } from '@/constants/palette';
import type { TripRoute } from '@/lib/trip-route';

export default function RouteMap({ route }: { route: TripRoute }) {
  const available = route.points.length > 0;
  return (
    <View style={[styles.card, !available && styles.unavailable]}>
      <Text style={styles.title}>{available ? 'Route recorded' : 'Route unavailable'}</Text>
      <Text style={styles.body}>
        {available
          ? 'The route map is shown in the phone app.'
          : 'There weren’t enough usable GPS readings.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.card, padding: 16, gap: 4, backgroundColor: Palette.surface },
  unavailable: { alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '600', color: Palette.text },
  body: { textAlign: 'center', fontSize: 14, color: Palette.textSecondary },
});
