import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { Palette, Radius } from '@/constants/palette';
import type { TripRoute } from '@/lib/trip-route';

const EDGE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 };
const LOAD_TIMEOUT_MS = 10000;

export default function RouteMap({ route }: { route: TripRoute }) {
  if (route.points.length === 0) {
    const body = route.locatedReadings > 0
      ? 'There aren’t enough location readings to draw a route.'
      : 'This trip has no usable location readings, so no route can be shown.';
    return <RouteMessage title="Route unavailable" body={body} />;
  }

  return (
    <RouteMapBoundary>
      <RouteMapView route={route} />
    </RouteMapBoundary>
  );
}

function RouteMapView({ route }: { route: TripRoute }) {
  const mapRef = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [sized, setSized] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (ready && sized) {
      mapRef.current?.fitToCoordinates(route.points, { edgePadding: EDGE_PADDING, animated: false });
    }
  }, [ready, sized, route.points]);

  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(() => setTimedOut(true), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loaded]);

  if (timedOut) {
    return <RouteMessage title="Map could not be loaded" body="The route was recorded, but the map did not finish loading. Go back and open the trip again." />;
  }

  const start = route.points[0];
  const end = route.points[route.points.length - 1];

  return (
    <View
      accessibilityLabel="Map of the recorded route"
      style={styles.card}
      onLayout={event => setSized(event.nativeEvent.layout.width > 0 && event.nativeEvent.layout.height > 0)}>
      <MapView
        ref={mapRef}
        style={styles.map}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        onMapReady={() => {
          setReady(true);
          if (Platform.OS !== 'android') setLoaded(true);
        }}
        onMapLoaded={() => setLoaded(true)}>
        {route.segments.map((segment, index) => (
          <Polyline key={index} coordinates={segment} strokeColor={Palette.teal} strokeWidth={4} />
        ))}
        <Marker coordinate={start} title="Start" pinColor={Palette.teal} />
        <Marker coordinate={end} title="End" pinColor={Palette.navy} />
      </MapView>
      <Text style={styles.label}>Recorded route</Text>
      {loaded ? null : <Text style={styles.loading}>Loading map...</Text>}
    </View>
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
  loading: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    fontSize: 13,
    color: Palette.textSecondary,
  },
  message: { justifyContent: 'center', padding: 16, gap: 4 },
  messageTitle: { fontSize: 16, fontWeight: '600', color: Palette.text },
  messageBody: { fontSize: 14, color: Palette.textSecondary },
});
