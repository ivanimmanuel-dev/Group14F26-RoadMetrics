import { backgroundRecordingEnabled, createBackgroundRecorder } from '@/lib/background-recording';
import SelectedDriverCard from '@/components/selected-driver-card';
import { useOptionalDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { getCurrentDriverProfile } from '@/lib/auth';
import { createTripRecorder, type RecorderState } from '@/lib/trip-recorder';
import { formatDuration, formatShortDate, formatSpeedKmh } from '@/lib/trip-format';
import { loadTripWithStatistics } from '@/lib/trip-statistics';
import { cloudTrips } from '@/storage/cloud-trips';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

export default function HomeScreen() {
  const selectedProfile = useOptionalDriverProfile();
  const recorder = useRef<
    ReturnType<typeof createTripRecorder> | ReturnType<typeof createBackgroundRecorder> | null
  >(null);
  const [state, setState] = useState<RecorderState>({
    phase: 'loading',
    trip: null,
    driver: '',
    message: '',
  });
  const [latestSave, setLatestSave] = useState<RecorderState['trip']>(null);
  const [dismissedSave, setDismissedSave] = useState<RecorderState['trip']>(null);
  const [compact, setCompact] = useState<boolean>();
  const [tripPanelHeight, setTripPanelHeight] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const options = {
        profile: async () => {
          const current = await getCurrentDriverProfile();
          if (selectedProfile && current.id !== selectedProfile.id)
            throw new Error('The selected driver changed. Reopen Home.');
          return current;
        },
        permission: async () => (await Location.requestForegroundPermissionsAsync()).granted,
        watch: (
          reading: Parameters<typeof Location.watchPositionAsync>[1],
          error: Parameters<typeof Location.watchPositionAsync>[2],
        ) =>
          Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: 1000,
              distanceInterval: 0,
            },
            reading,
            error,
          ),
        storage: AsyncStorage,
        save: (trip: import('@/types/trip').Trip, owner: string) =>
          cloudTrips.saveTrip(trip, owner),
        uuid: randomUUID,
        now: Date.now,
      };
      const current = backgroundRecordingEnabled
        ? createBackgroundRecorder(options)
        : createTripRecorder(options);
      recorder.current = current;
      const unsubscribe = current.subscribe(() => {
        const snapshot = current.getSnapshot();
        if (snapshot.phase === 'recording') setNow(Date.now());
        setState(snapshot);
        if (snapshot.phase === 'saved') setLatestSave(snapshot.trip);
      });
      setState(current.getSnapshot());
      void current.initialize();
      let checking = false;
      async function checkPermission() {
        if (checking || current.getSnapshot().phase !== 'recording') return;
        checking = true;
        try {
          if (backgroundRecordingEnabled) await current.initialize();
          const permission = await Location.getForegroundPermissionsAsync();
          if (recorder.current === current && !permission.granted) {
            void current.interrupt(
              'Location permission was withdrawn. Existing readings were retained.',
            );
          }
        } catch {
          if (recorder.current === current)
            void current.interrupt('Could not verify location permission. Resume to retry.');
        } finally {
          checking = false;
        }
      }
      const appState = AppState.addEventListener('change', (next) => {
        if (next === 'background' && !backgroundRecordingEnabled)
          void current.interrupt('App moved to the background. Resume to collect locations again.');
        if (next === 'active') void checkPermission();
      });
      const permissionTimer = setInterval(() => {
        void checkPermission();
      }, 2000);
      return () => {
        recorder.current = null;
        unsubscribe();
        clearInterval(permissionTimer);
        appState.remove();
        current.dispose();
      };
    }, [selectedProfile]),
  );

  useEffect(() => {
    if (state.phase !== 'recording') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.phase]);

  const { trip, phase } = state;
  const showSaved = phase === 'saved' && dismissedSave !== trip;
  const displayPhase = phase === 'saved' && !showSaved ? 'idle' : phase;

  useEffect(() => {
    if (phase !== 'saved') return;
    const timer = setTimeout(() => setDismissedSave(trip), 3000);
    return () => clearTimeout(timer);
  }, [phase, trip]);

  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReducedMotion(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const active = trip !== null && trip.endedAt === null;
  const recording = phase === 'recording';
  const locationMessage = recording
    ? 'Keep your phone secured while driving.'
    : 'Location is used during active trips.';
  const locationOpacity = useCopyFade(locationMessage, reducedMotion);
  const interrupted = phase === 'interrupted';
  const saveFailed = phase === 'save-failed';
  const notice = phase === 'save-failed' ? saveFailureNotice(state.message) : state.message;
  const indicator = recording
    ? 'recording'
    : interrupted
      ? 'paused'
      : showSaved
        ? 'saved'
        : phase === 'saving' || phase === 'starting' || phase === 'loading'
          ? 'waiting'
          : phase === 'save-failed'
            ? 'error'
            : 'play';
  const canStart = ['idle', 'saved', 'interrupted'].includes(phase);
  const canEnd = !!trip && ['recording', 'interrupted', 'save-failed'].includes(phase);
  const elapsed = trip?.startedAt
    ? Math.max(
        0,
        Math.floor(
          ((trip.endedAt ? Date.parse(trip.endedAt) : now) - Date.parse(trip.startedAt)) / 1000,
        ),
      )
    : 0;
  return (
    <ScreenSafeArea
      edges={Platform.OS === 'web' ? undefined : ['top', 'left', 'right']}
      style={styles.container}
    >
      <ScrollView
        testID="home-viewport"
        onLayout={({
          nativeEvent: {
            layout: { height },
          },
        }) => {
          if (height > 0) setCompact(height < 740);
        }}
        contentContainerStyle={[styles.content, compact && styles.compactContent]}
      >
        {compact !== undefined && (
          <>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>
                RoadMetrics
              </Text>
              <Text style={styles.tagline}>Your journey, measured.</Text>
            </View>
            <SelectedDriverCard compact={compact} />
            <View style={[styles.card, compact && styles.compactHeroCard]}>
              <FadingHeading
                reducedMotion={reducedMotion}
                title={active || saveFailed ? 'Current trip' : 'Ready when you are.'}
                subtitle={
                  recording
                    ? 'Recording'
                    : interrupted
                      ? 'GPS collection paused'
                      : saveFailed
                        ? 'Recording ended'
                        : active
                          ? ''
                          : 'Start a trip to record your drive.'
                }
              />
              <View
                onLayout={
                  interrupted
                    ? undefined
                    : (event) => setTripPanelHeight(event.nativeEvent.layout.height)
                }
                style={[
                  styles.tripPanel,
                  compact && styles.compactTripPanel,
                  interrupted && tripPanelHeight > 0 && { minHeight: tripPanelHeight, flexGrow: 0 },
                ]}
              >
                <TripIndicator kind={indicator} compact={compact} reducedMotion={reducedMotion} />
                <View style={[styles.tripStatus, compact && styles.compactTripStatus]}>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[styles.status, showSaved && styles.savedStatus]}
                  >
                    {
                      {
                        loading: 'Preparing recording',
                        idle: 'No active trip',
                        starting: 'Starting GPS...',
                        recording: 'Trip in progress',
                        interrupted: 'Recording interrupted',
                        saving: 'Saving trip...',
                        saved: 'Trip saved',
                        'save-failed': 'Save failed',
                      }[displayPhase]
                    }
                  </Text>
                  {active && !interrupted && (
                    <Text style={styles.elapsed}>
                      Elapsed time:{' '}
                      <Text style={styles.elapsedValue}>{formatDuration(elapsed)}</Text>
                    </Text>
                  )}
                </View>
              </View>
              {interrupted && (
                <Text style={[styles.subtitle, styles.centeredNotice]}>
                  {interruptionReason(state.message)}
                </Text>
              )}
              {!!notice && !interrupted && phase !== 'saving' && phase !== 'saved' && (
                <Text
                  accessibilityRole="alert"
                  style={
                    phase === 'save-failed' ||
                    notice === 'Allow notifications in Android settings.' ||
                    notice === 'Couldn\u2019t start recording. Please try again.'
                      ? [styles.subtitle, styles.centeredNotice]
                      : undefined
                  }
                >
                  {notice}
                </Text>
              )}
              <View style={styles.locationNotice}>
                <Svg aria-hidden={true} width={20} height={20} viewBox="0 0 24 24" fill="none">
                  <Path
                    d="M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z"
                    stroke={Palette.textSecondary}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
                <View style={styles.locationDivider} />
                <Animated.Text
                  style={[styles.subtitle, styles.locationText, { opacity: locationOpacity }]}
                >
                  {locationMessage}
                </Animated.Text>
              </View>
              {((!active && !canEnd) || phase === 'interrupted') && (
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.button,
                    !canStart && styles.disabled,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => {
                    void recorder.current?.start();
                  }}
                  disabled={!canStart}
                >
                  {canStart && (
                    <Svg
                      aria-hidden={true}
                      width={17}
                      height={17}
                      viewBox="0 0 24 24"
                      fill={Palette.navyText}
                    >
                      <Path d={playPath} />
                    </Svg>
                  )}
                  <Text style={styles.buttonText}>
                    {phase === 'starting'
                      ? 'Starting…'
                      : phase === 'interrupted'
                        ? 'Resume Trip'
                        : 'Start Trip'}
                  </Text>
                </Pressable>
              )}
              {canEnd && (
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.button,
                    phase === 'interrupted' && styles.secondaryButton,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={() => {
                    void recorder.current?.end();
                  }}
                >
                  {phase !== 'save-failed' && (
                    <Svg
                      aria-hidden={true}
                      width={16}
                      height={16}
                      viewBox="0 0 24 24"
                      fill={active && !recording ? Palette.text : Palette.navyText}
                    >
                      <Path d="M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
                    </Svg>
                  )}
                  <Text
                    style={phase === 'interrupted' ? styles.secondaryButtonText : styles.buttonText}
                  >
                    {phase === 'save-failed' ? 'Retry Save' : 'End Trip'}
                  </Text>
                </Pressable>
              )}
            </View>
            {phase === 'loading' && !!state.message && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void recorder.current?.initialize();
                }}
              >
                <Text>Retry preparing recording</Text>
              </Pressable>
            )}
            {selectedProfile && (
              <LastTrip
                key={selectedProfile.id}
                profileId={selectedProfile.id}
                latestSave={latestSave}
                compact={compact}
              />
            )}
          </>
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}
function LastTrip({
  profileId,
  latestSave,
  compact,
}: {
  profileId: string;
  latestSave: RecorderState['trip'];
  compact: boolean;
}) {
  const [lastTrip, setLastTrip] = useState<Awaited<
    ReturnType<typeof loadTripWithStatistics>
  > | null>();
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let focused = true;
      setFailed(false);
      async function load() {
        try {
          const [latest] = await cloudTrips.listTripSummaries(profileId, 1);
          const getTrip =
            latestSave && latestSave.driverProfileId === profileId && latestSave.id === latest?.id
              ? async () => latestSave
              : cloudTrips.getTrip;
          const result = latest
            ? await loadTripWithStatistics(getTrip, profileId, latest.id)
            : null;
          if (focused) setLastTrip(result);
        } catch {
          if (focused) setFailed(true);
        }
      }
      void load();
      return () => {
        focused = false;
      };
    }, [profileId, latestSave]),
  );

  const { trip, statistics } = lastTrip ?? {};
  const { fontScale } = useWindowDimensions();
  const minHeight = (compact ? 35 : 47) + 80 * Math.max(1, fontScale);
  const cardStyle = StyleSheet.flatten([styles.card, compact && styles.compactCard, { minHeight }]);
  return (
    <View style={styles.lastTrip}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Last trip
        </Text>
        <Link href="/trips" asChild>
          <Pressable accessibilityRole="link" style={styles.historyLink}>
            <Text style={styles.linkText}>View all</Text>
            <Chevron size={14} />
          </Pressable>
        </Link>
      </View>
      {trip && statistics ? (
        <Link
          href={{
            pathname: '/trips/[tripId]',
            params: { tripId: trip.id, driverProfileId: profileId },
          }}
          asChild
        >
          <Pressable accessibilityRole="link" style={cardStyle}>
            <View style={styles.sectionHeader}>
              <Text style={styles.date}>{formatShortDate(trip.startedAt)}</Text>
              <View style={styles.tripMeta}>
                <Text style={styles.badge}>
                  {trip.isExample
                    ? 'Imported test data'
                    : trip.source === 'gps'
                      ? 'Recorded'
                      : 'Imported'}
                </Text>
                <Chevron size={16} />
              </View>
            </View>
            <View style={styles.metrics}>
              <View style={styles.metric}>
                <Text style={styles.value}>{formatDuration(statistics.durationSeconds)}</Text>
                <Text style={styles.subtitle}>Duration</Text>
              </View>
              <View style={[styles.metric, styles.dividedMetric]}>
                <Text style={styles.value}>
                  {formatSpeedKmh(statistics.maximumSpeedKmh)}
                  {statistics.maximumSpeedKmh !== null && <Text style={styles.unit}> km/h</Text>}
                </Text>
                <Text style={styles.subtitle}>Max speed</Text>
              </View>
            </View>
          </Pressable>
        </Link>
      ) : (
        <View style={cardStyle}>
          <Text style={styles.subtitle}>
            {failed
              ? 'Could not load the last trip.'
              : lastTrip === null
                ? 'No saved trips yet.'
                : 'Loading last trip…'}
          </Text>
        </View>
      )}
    </View>
  );
}

function saveFailureNotice(message: string) {
  if (message.includes('Device storage also failed')) {
    return 'Your phone couldn’t keep a local copy. Keep this screen open and tap Retry Save.';
  }
  if (message.startsWith('This trip was deleted.')) return message;
  return 'Check your connection and retry.';
}

function interruptionReason(message: string) {
  if (
    message.startsWith('The app moved to the background') ||
    message.startsWith('Recovered the latest checkpoint') ||
    message.startsWith('Recording screen closed')
  ) {
    return 'You left the recording screen.\nTap Resume Trip to continue.';
  }
  if (message.startsWith('Location permission')) {
    return 'Location permission is off.\nTurn it on before resuming.';
  }
  if (message.startsWith('Could not verify location permission')) {
    return 'Couldn’t check location permission.\nTap Resume Trip to try again.';
  }
  if (message.startsWith('Checkpoint failed')) {
    return 'Couldn’t save progress on this device.\nTap End Trip to retry saving.';
  }
  if (message.startsWith('Location collection interrupted')) {
    return 'Location updates stopped.\nTap Resume Trip to try again.';
  }
  return 'Recording paused.\nTap Resume Trip to continue.';
}

function useCopyFade(value: string, reducedMotion: boolean) {
  const [opacity] = useState(() => new Animated.Value(1));
  const previous = useRef(value);

  useLayoutEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    if (!changed || reducedMotion) return;

    opacity.setValue(0.68);
    const fade = Animated.timing(opacity, {
      toValue: 1,
      duration: 190,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    fade.start();
    return () => {
      fade.stop();
      opacity.setValue(1);
    };
  }, [opacity, reducedMotion, value]);

  return opacity;
}

function FadingHeading({
  title,
  subtitle,
  reducedMotion,
}: {
  title: string;
  subtitle: string;
  reducedMotion: boolean;
}) {
  const opacity = useCopyFade(title + '\n' + subtitle, reducedMotion);
  return (
    <Animated.View style={[styles.heroHeader, { opacity }]}>
      <Text accessibilityRole="header" style={styles.heroTitle}>
        {title}
      </Text>
      {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
    </Animated.View>
  );
}

function Chevron({ size }: { size: number }) {
  return (
    <Svg aria-hidden={true} width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="m9 6 6 6-6 6"
        stroke={Palette.textSecondary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const playPath = 'M8 5.6a1 1 0 0 1 1.5-.86l10 6.4a1 1 0 0 1 0 1.72l-10 6.4A1 1 0 0 1 8 18.4Z';
const recordingGreen = '#226E4A';
const recordingSoft = '#E4F1E9';

function TripIndicator({
  kind,
  compact,
  reducedMotion,
}: {
  kind: 'play' | 'paused' | 'recording' | 'saved' | 'waiting' | 'error';
  compact: boolean;
  reducedMotion: boolean;
}) {
  const [pulse] = useState(() => new Animated.Value(0));
  const [entrance] = useState(() => new Animated.Value(1));
  const recording = kind === 'recording';

  useEffect(() => {
    if (reducedMotion) return;
    entrance.setValue(0);
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    animation.start();
    return () => {
      animation.stop();
      entrance.setValue(1);
    };
  }, [kind, entrance, reducedMotion]);

  useEffect(() => {
    if (!recording || reducedMotion) return;
    const animation = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 2200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: Platform.OS !== 'web',
        isInteraction: false,
      }),
    );
    animation.start();
    return () => {
      animation.stop();
      pulse.setValue(0);
    };
  }, [pulse, recording, reducedMotion]);

  return (
    <View
      style={[
        styles.statusIcon,
        compact && styles.compactIcon,
        recording && styles.recordingIcon,
        kind === 'saved' && styles.savedIcon,
      ]}
      accessible={false}
    >
      <Animated.View
        style={[
          styles.iconContent,
          compact && styles.compactIconContent,
          !reducedMotion && {
            opacity: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
            transform: [
              { scale: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
            ],
          },
        ]}
      >
        {recording ? (
          <>
            {!reducedMotion && (
              <Animated.View
                style={[
                  styles.recordingRing,
                  {
                    opacity: pulse.interpolate({
                      inputRange: [0, 0.18, 0.48, 1],
                      outputRange: [0, 0.65, 0.4, 0],
                    }),
                    transform: [
                      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.56, 1] }) },
                    ],
                  },
                ]}
              />
            )}
            <View style={styles.recordingBall} />
          </>
        ) : (
          <Svg aria-hidden={true} width={26} height={26} viewBox="0 0 24 24" fill="none">
            {kind === 'play' && <Path d={playPath} fill={Palette.navy} />}
            {kind === 'paused' && (
              <>
                <Rect x={6.5} y={5} width={4} height={14} rx={1} fill={Palette.amber} />
                <Rect x={13.5} y={5} width={4} height={14} rx={1} fill={Palette.amber} />
              </>
            )}
            {kind === 'saved' && (
              <Path
                d="m5 12 4 4L19 6"
                stroke={recordingGreen}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {kind === 'waiting' && (
              <Path
                d="M5 12h.01m6.99 0h.01m6.99 0h.01"
                stroke={Palette.textSecondary}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
            )}
            {kind === 'error' && (
              <Path
                d="M12 6v7m0 4h.01"
                stroke={Palette.amber}
                strokeWidth={2.3}
                strokeLinecap="round"
              />
            )}
          </Svg>
        )}
      </Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Palette.canvas },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    gap: 16,
  },
  compactContent: { flexGrow: 1, paddingTop: 12, paddingBottom: 10, gap: 12 },
  header: { gap: 4, paddingTop: 4, paddingBottom: 2 },
  title: { fontSize: 37, fontWeight: '800', letterSpacing: -1.6, color: Palette.text },
  tagline: { fontSize: 15, color: Palette.textSecondary },
  subtitle: { fontSize: 14, color: Palette.textSecondary },
  card: {
    backgroundColor: Palette.background,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 16,
    gap: 12,
  },
  compactCard: { padding: 12, gap: 9 },
  compactHeroCard: { flexGrow: 1, padding: 12, gap: 9 },
  heroHeader: { gap: 4 },
  heroTitle: { color: Palette.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.7 },
  tripPanel: {
    backgroundColor: '#F3F6F9',
    borderRadius: 15,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 7,
  },
  compactTripPanel: { flexGrow: 1, justifyContent: 'center', paddingVertical: 6, gap: 3 },
  statusIcon: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  compactIcon: { width: 48, height: 48 },
  recordingIcon: { backgroundColor: 'transparent', borderWidth: 0 },
  savedIcon: { backgroundColor: recordingSoft, borderColor: '#D4E8DC' },
  iconContent: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  compactIconContent: { width: 44, height: 44 },
  tripStatus: {
    minHeight: 56,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  compactTripStatus: { minHeight: 44, gap: 1 },
  status: { fontSize: 15, fontWeight: '700', textAlign: 'center', color: Palette.text },
  centeredNotice: { textAlign: 'center', paddingHorizontal: 4 },
  savedStatus: { color: recordingGreen },
  elapsed: { fontSize: 14, textAlign: 'center', color: Palette.textSecondary },
  elapsedValue: { color: Palette.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
  locationNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  locationDivider: { width: 1, height: 16, backgroundColor: Palette.border },
  locationText: { flexShrink: 1 },
  button: {
    minHeight: MinTouchTarget + 2,
    padding: 12,
    borderRadius: Radius.control,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.navy,
  },
  buttonPressed: { opacity: 0.84 },
  secondaryButton: { backgroundColor: Palette.surface },
  disabled: { opacity: 0.45 },
  buttonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: Palette.navyText,
  },
  secondaryButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: Palette.text,
  },
  lastTrip: { gap: 5 },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { fontSize: 23, fontWeight: '800', color: Palette.text, letterSpacing: -0.6 },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: MinTouchTarget,
    paddingLeft: 8,
  },
  linkText: { color: Palette.navy, fontSize: 14, fontWeight: '700' },
  date: { fontSize: 16, fontWeight: '700', color: Palette.text },
  tripMeta: { flexDirection: 'row', flexShrink: 1, alignItems: 'center', gap: 5 },
  badge: {
    flexShrink: 1,
    backgroundColor: Palette.surface,
    borderRadius: Radius.pill,
    paddingVertical: 4,
    paddingHorizontal: 9,
    color: Palette.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  metrics: { flexDirection: 'row' },
  metric: { flex: 1, minWidth: 0, gap: 3 },
  dividedMetric: { borderLeftWidth: 1, borderLeftColor: Palette.border, paddingLeft: 14 },
  value: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: Palette.text,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontSize: 13, fontWeight: '600', letterSpacing: 0, color: Palette.textSecondary },
  recordingBall: {
    width: 13,
    height: 13,
    borderRadius: Radius.pill,
    backgroundColor: recordingGreen,
  },
  recordingRing: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: recordingGreen,
  },
});
