import { StyleSheet, Text, View } from 'react-native';

import { Palette, Radius } from '@/constants/palette';
import type { TripRoute } from '@/lib/trip-route';

export default function RouteMap({ route }: { route: TripRoute }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{route.points.length > 0 ? 'Route recorded' : 'Route unavailable'}</Text>
      <Text style={styles.body}>The route map is shown in the phone app.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.card, padding: 16, gap: 4, backgroundColor: Palette.surface },
  title: { fontSize: 16, fontWeight: '600', color: Palette.text },
  body: { fontSize: 14, color: Palette.textSecondary },
});
