import { Component, useRef, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { Palette, Radius } from '@/constants/palette';
import type { TripRoute } from '@/lib/trip-route';

const EDGE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 };

export default function RouteMap({ route }: { route: TripRoute }) {
  const mapRef = useRef<MapView>(null);

  if (route.points.length === 0) {
    return <RouteMessage title="Route unavailable" body="This trip has no usable location readings, so no route can be shown." />;
  }

  const start = route.points[0];
  const end = route.points[route.points.length - 1];

  return (
    <RouteMapBoundary>
      <View accessibilityLabel="Map of the recorded route" style={styles.card}>
        <MapView
          ref={mapRef}
          style={styles.map}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          onMapReady={() => mapRef.current?.fitToCoordinates(route.points, { edgePadding: EDGE_PADDING, animated: false })}>
          {route.segments.map((segment, index) => (
            <Polyline key={index} coordinates={segment} strokeColor={Palette.teal} strokeWidth={4} />
          ))}
          <Marker coordinate={start} title="Start" pinColor={Palette.teal} />
          <Marker coordinate={end} title="End" pinColor={Palette.navy} />
        </MapView>
        <Text style={styles.label}>Recorded route</Text>
      </View>
    </RouteMapBoundary>
  );
}

function RouteMessage({ title, body }: { title: string; body: string }) {
  return (
    <View accessibilityRole="alert" style={[styles.card, styles.message]}>
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.messageBody}>{body}</Text>
    </View>
  );
}

class RouteMapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <RouteMessage title="Map could not be loaded" body="The route was recorded, but the map failed to load. Go back and open the trip again." />;
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  card: {
    height: 220,
    borderRadius: Radius.card,
    overflow: 'hidden',
    backgroundColor: Palette.surface,
  },
  map: { flex: 1 },
  label: {
    position: 'absolute',
    top: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    backgroundColor: Palette.tealSoft,
    color: Palette.teal,
    fontSize: 13,
    fontWeight: '600',
  },
  message: { justifyContent: 'center', padding: 16, gap: 4 },
  messageTitle: { fontSize: 16, fontWeight: '600', color: Palette.text },
  messageBody: { fontSize: 14, color: Palette.textSecondary },
});
