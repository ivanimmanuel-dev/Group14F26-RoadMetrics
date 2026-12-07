import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import type { TripRoute } from '@/lib/trip-route';

const EDGE_PADDING = { top: 48, right: 48, bottom: 48, left: 48 };
const LOAD_TIMEOUT_MS = 10000;
const EXPAND_ICON = 'M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6';

export default function RouteMap({ route }: { route: TripRoute }) {
  const [expanded, setExpanded] = useState(false);
  const insets = useSafeAreaInsets();
  const android = Platform.OS === 'android';
  const nativeBackFeedback = android && !__DEV__;
  const close = () => setExpanded(false);

  if (route.points.length === 0) {
    return (
      <RouteMessage
        title="Route unavailable"
        centered
        body="There weren’t enough usable GPS readings."
      />
    );
  }

  return (
    <>
      {expanded ? (
        <View style={styles.card} />
      ) : (
        <RouteMapBoundary>
          <RouteMapView route={route} onExpand={() => setExpanded(true)} />
        </RouteMapBoundary>
      )}
      {expanded && (
        <Modal
          visible
          animationType="slide"
          presentationStyle="fullScreen"
          statusBarTranslucent={android}
          navigationBarTranslucent={android}
          onRequestClose={close}
        >
          <ScreenSafeArea
            edges={android ? ['top', 'left', 'right'] : undefined}
            style={styles.fullScreen}
          >
            <View style={styles.fullScreenHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                android_ripple={
                  nativeBackFeedback
                    ? { color: `${Palette.navy}1F`, borderless: true, radius: MinTouchTarget / 2 }
                    : undefined
                }
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && !nativeBackFeedback && styles.controlPressed,
                ]}
              >
                <Svg aria-hidden width={22} height={22} viewBox="0 0 24 24" fill="none">
                  <Path
                    d="m14 6-6 6 6 6"
                    stroke={Palette.navy}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </Pressable>
              <Text accessibilityRole="header" style={styles.fullScreenTitle}>
                Recorded route
              </Text>
              <View style={styles.headerSpacer} />
            </View>
            <RouteMapBoundary>
              <RouteMapView route={route} fullScreen bottomInset={android ? insets.bottom : 0} />
            </RouteMapBoundary>
          </ScreenSafeArea>
        </Modal>
      )}
    </>
  );
}

function RouteMapView({
  route,
  fullScreen = false,
  bottomInset = 0,
  onExpand,
}: {
  route: TripRoute;
  fullScreen?: boolean;
  bottomInset?: number;
  onExpand?: () => void;
}) {
  const mapRef = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [sized, setSized] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (ready && sized) {
      mapRef.current?.fitToCoordinates(route.points, {
        edgePadding: EDGE_PADDING,
        animated: false,
      });
    }
  }, [ready, sized, route.points]);

  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(() => setTimedOut(true), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loaded]);

  if (timedOut) {
    return (
      <RouteMessage
        title="Map could not be loaded"
        body="Check your connection and reopen the trip."
      />
    );
  }

  const start = route.points[0];
  const end = route.points[route.points.length - 1];

  return (
    <View
      accessibilityLabel="Map of the recorded route"
      style={[styles.card, fullScreen && styles.fullMap]}
    >
      <MapView
        ref={mapRef}
        style={styles.map}
        onLayout={(event) =>
          setSized(event.nativeEvent.layout.width > 0 && event.nativeEvent.layout.height > 0)
        }
        scrollEnabled={fullScreen}
        zoomEnabled={fullScreen}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        mapPadding={
          bottomInset > 0 ? { top: 0, right: 0, bottom: bottomInset, left: 0 } : undefined
        }
        onMapReady={() => {
          setReady(true);
          if (Platform.OS !== 'android') setLoaded(true);
        }}
        onMapLoaded={() => setLoaded(true)}
      >
        {route.segments.map((segment, index) => (
          <Polyline
            key={index}
            coordinates={segment}
            strokeColor={Palette.teal}
            strokeWidth={fullScreen ? 5 : 4}
            lineCap="round"
            lineJoin="round"
          />
        ))}
        <Marker coordinate={start} title="Start" pinColor={Palette.teal} />
        <Marker coordinate={end} title="End" pinColor={Palette.navy} />
      </MapView>
      {!fullScreen && <Text style={styles.label}>Recorded route</Text>}
      {onExpand && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Expand route map"
          onPress={onExpand}
          style={({ pressed }) => [styles.expandButton, pressed && styles.controlPressed]}
        >
          <Svg aria-hidden width={21} height={21} viewBox="0 0 24 24" fill="none">
            <Path
              d={EXPAND_ICON}
              stroke={Palette.navy}
              strokeOpacity={0.55}
              strokeWidth={3.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Path
              d={EXPAND_ICON}
              stroke={Palette.navyText}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
      )}
      {loaded ? null : <Text style={styles.loading}>Loading map...</Text>}
    </View>
  );
}

function RouteMessage({
  title,
  body,
  centered = false,
}: {
  title: string;
  body: string;
  centered?: boolean;
}) {
  return (
    <View accessibilityRole="alert" style={[styles.card, styles.message]}>
      <Text style={[styles.messageTitle, centered && styles.centeredMessage]}>{title}</Text>
      <Text style={[styles.messageBody, centered && styles.centeredMessage]}>{body}</Text>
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
      return (
        <RouteMessage
          title="Map could not be loaded"
          body="Check your connection and reopen the trip."
        />
      );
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
  fullScreen: { flex: 1, backgroundColor: Palette.background },
  fullScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
  },
  fullScreenTitle: {
    flex: 1,
    textAlign: 'center',
    color: Palette.text,
    fontSize: 17,
    fontWeight: '700',
  },
  closeButton: {
    width: MinTouchTarget,
    minHeight: MinTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: { width: MinTouchTarget },
  fullMap: { flex: 1, height: undefined, borderRadius: 0 },
  expandButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: MinTouchTarget,
    height: MinTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlPressed: { opacity: 0.58 },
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
  centeredMessage: { textAlign: 'center' },
  messageTitle: { fontSize: 16, fontWeight: '600', color: Palette.text },
  messageBody: { fontSize: 14, color: Palette.textSecondary },
});
