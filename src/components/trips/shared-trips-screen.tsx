import { router, Stack, useFocusEffect } from 'expo-router';
import { FadePressable } from '@/components/trips/fade-pressable';
import { useCallback, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import RouteMap from '@/components/trips/route-map';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import { panelStyles as ui } from '@/components/panel-styles';
import { formatDuration, formatLongDate, formatTime } from '@/lib/trip-format';
import { buildTripRoute, type TripRoute } from '@/lib/trip-route';
import {
  cloudSharedResults,
  SharedRoutePageSize,
  SharedTripPageSize,
  type SharedDriver,
  type SharedTripPage,
} from '@/storage/cloud-shared-results';

type Selection = { driverId: string; offset: number; tripId?: string };
type ScreenState =
  | { kind: 'loading' | 'error' | 'unavailable' }
  | { kind: 'drivers'; drivers: SharedDriver[] }
  | {
      kind: 'trips';
      driver: SharedDriver;
      page: SharedTripPage;
      route?: TripRoute;
      routeError?: boolean;
    };

export default function SharedTripsScreen({ driverId }: { driverId?: string }) {
  const profile = useSelectedDriverProfile();
  return <SharedTrips key={`${profile.account_id}:${driverId ?? ''}`} driverId={driverId} />;
}

function SharedTrips({ driverId }: { driverId?: string }) {
  const [selection, setSelection] = useState<Selection | null>(() =>
    driverId ? { driverId, offset: 0 } : null,
  );
  const [driverName, setDriverName] = useState<string>();
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const request = useRef(0);
  const keepPageOnSelectionChange = useRef(false);

  const load = useCallback(
    async (keepPage = false) => {
      const generation = ++request.current;
      const current = () => generation === request.current;
      setState((currentState) =>
        keepPage && currentState.kind === 'trips'
          ? { ...currentState, route: undefined, routeError: false }
          : { kind: 'loading' },
      );
      let checkedPage: Extract<ScreenState, { kind: 'trips' }> | undefined;

      try {
        const drivers = await cloudSharedResults.listDrivers();
        if (!current()) return;
        if (!selection) {
          setState({ kind: 'drivers', drivers });
          return;
        }
        const driver = drivers.find((row) => row.id === selection.driverId);
        if (!driver) {
          setDriverName(undefined);
          setState({ kind: 'unavailable' });
          return;
        }
        setDriverName(driver.displayName);
        const page = await cloudSharedResults.listTrips(driver.id, selection.offset);
        if (!current()) return;
        if (
          !page ||
          (selection.tripId && !page.trips.some((trip) => trip.id === selection.tripId))
        ) {
          setState({ kind: 'unavailable' });
          return;
        }
        if (!selection.tripId || page.scope !== 'summary_and_route') {
          setState({ kind: 'trips', driver, page });
          return;
        }

        checkedPage = { kind: 'trips', driver, page };
        const first = await cloudSharedResults.getRoute(driver.id, selection.tripId);
        if (!current()) return;
        if (!first) {
          setState({ kind: 'unavailable' });
          return;
        }
        const samples = [...first.samples];
        let batch = first.samples;
        while (batch.length === SharedRoutePageSize) {
          const next = await cloudSharedResults.getRoute(
            driver.id,
            selection.tripId,
            batch[batch.length - 1].sequence,
          );
          if (!current()) return;
          if (!next) {
            setState({ kind: 'unavailable' });
            return;
          }
          batch = next.samples;
          samples.push(...batch);
        }
        const route = buildTripRoute({
          id: first.tripId,
          driverProfileId: first.driverProfileId,
          startedAt: first.startedAt,
          endedAt: first.endedAt,
          source: first.source,
          status: 'saved',
          interruptions: first.interruptions,
          samples: samples.map((sample) => ({
            ...sample,
            source: first.source,
            speed: null,
            speedUnit: 'm/s',
          })),
        });
        setState({ ...checkedPage, route });
      } catch {
        if (current())
          setState(checkedPage ? { ...checkedPage, routeError: true } : { kind: 'error' });
      }
    },
    [selection],
  );

  useFocusEffect(
    useCallback(() => {
      const keepPage = keepPageOnSelectionChange.current;
      keepPageOnSelectionChange.current = false;
      void load(keepPage);
      const subscription = AppState.addEventListener('change', (status) => {
        if (status === 'active') void load();
        else {
          request.current++;
          setState({ kind: 'loading' });
        }
      });
      return () => {
        request.current++;
        subscription.remove();
      };
    }, [load]),
  );

  function show(next: Selection) {
    const samePage =
      !!selection && next.driverId === selection.driverId && next.offset === selection.offset;
    keepPageOnSelectionChange.current = samePage;
    request.current++;
    setState((currentState) =>
      samePage && currentState.kind === 'trips'
        ? { ...currentState, route: undefined, routeError: false }
        : { kind: 'loading' },
    );
    setSelection(next);
  }

  const sharedBy = state.kind === 'unavailable' ? undefined : driverName;

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={ui.screen}>
      <Stack.Screen
        options={{
          title: sharedBy ? `Shared by ${sharedBy}` : 'Shared with me',
          headerTintColor: Palette.teal,
          headerTitleStyle: { color: Palette.teal, fontWeight: '700' },
        }}
      />
      <ScrollView contentContainerStyle={ui.content}>
        {state.kind === 'trips' && (
          <View style={ui.badge}>
            <Text style={ui.badgeText}>
              {state.page.scope === 'summary_and_route' ? 'Summaries and routes' : 'Summaries only'}
            </Text>
          </View>
        )}
        {state.kind === 'loading' && <LoadingMessage label="Loading shared results" />}
        {state.kind === 'error' && (
          <StateMessage
            title="Could not load shared results"
            message="Check your connection and try again."
            isError
            centered
            actionLabel="Retry"
            onAction={() => void load()}
          />
        )}
        {state.kind === 'unavailable' && (
          <StateMessage
            title="Shared result unavailable"
            message="This driver profile or trip may no longer be shared with you."
          />
        )}
        {state.kind === 'drivers' &&
          (state.drivers.length > 0 ? (
            state.drivers.map((driver) => (
              <FadePressable
                key={driver.id}
                accessibilityRole="button"
                style={[ui.card, styles.driverRow]}
                onPress={() =>
                  router.push({
                    pathname: '/trips/shared/[driverId]',
                    params: { driverId: driver.id },
                  })
                }
              >
                <View style={styles.avatar}>
                  <Text aria-hidden style={styles.initial}>
                    {driver.displayName.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.driverCopy}>
                  <Text style={ui.label}>{driver.displayName}</Text>
                  <Text style={ui.body}>
                    {driver.scope === 'summary_and_route'
                      ? 'Summaries and routes'
                      : 'Summaries only'}
                  </Text>
                </View>
                <Text aria-hidden style={styles.chevron}>
                  ›
                </Text>
              </FadePressable>
            ))
          ) : (
            <StateMessage
              title="No shared driver profiles"
              message="When someone shares a driver profile with you, its trips will appear here."
            />
          ))}
        {state.kind === 'trips' && selection && (
          <>
            {state.page.trips.length === 0 && (
              <StateMessage
                title="No shared trips"
                message="Saved trips shared with your account will appear here."
              />
            )}
            {state.page.trips.map((trip) => {
              const canViewRoute = state.page.scope === 'summary_and_route';
              const expanded = canViewRoute && selection.tripId === trip.id;
              return (
                <View key={trip.id} style={ui.card}>
                  <View style={ui.header}>
                    <Text style={ui.label}>{formatLongDate(trip.startedAt)}</Text>
                    <Text style={ui.body}>{formatTime(trip.startedAt)}</Text>
                  </View>
                  <View style={ui.badge}>
                    <Text style={ui.badgeText}>
                      {trip.isExample
                        ? 'Imported test data'
                        : trip.source === 'gps'
                          ? 'Recorded'
                          : 'Imported'}
                    </Text>
                  </View>
                  <View style={ui.actions}>
                    <View style={styles.metric}>
                      <Text style={[ui.label, styles.metricText]}>
                        {formatDuration(trip.durationSeconds)}
                      </Text>
                      <Text style={[ui.body, styles.metricText]}>Duration</Text>
                    </View>
                    <View style={styles.metric}>
                      <Text style={[ui.label, styles.metricText]}>{trip.score ?? '—'}</Text>
                      <Text style={[ui.body, styles.metricText]}>
                        {trip.score !== null
                          ? 'Score'
                          : trip.analysisStatus === 'insufficient-data'
                            ? 'Insufficient data'
                            : 'Score unavailable'}
                      </Text>
                    </View>
                  </View>
                  {canViewRoute && (
                    <Action
                      label={expanded ? 'Hide route' : 'View route'}
                      expanded={expanded}
                      onPress={() => show({ ...selection, tripId: expanded ? undefined : trip.id })}
                    />
                  )}
                  {expanded &&
                    (state.routeError ? (
                      <StateMessage
                        title="Could not load route"
                        message="Check your connection and try again."
                        isError
                        centered
                        actionLabel="Retry"
                        onAction={() => void load(true)}
                      />
                    ) : state.route ? (
                      <RouteMap route={state.route} />
                    ) : (
                      <LoadingMessage label="Loading route" />
                    ))}
                </View>
              );
            })}
            {(selection.offset > 0 || state.page.trips.length === SharedTripPageSize) && (
              <View style={ui.actions}>
                {selection.offset > 0 && (
                  <Action
                    label="Previous trips"
                    onPress={() =>
                      show({
                        driverId: selection.driverId,
                        offset: Math.max(selection.offset - SharedTripPageSize, 0),
                      })
                    }
                  />
                )}
                {state.page.trips.length === SharedTripPageSize && (
                  <Action
                    label="More trips"
                    onPress={() =>
                      show({
                        driverId: selection.driverId,
                        offset: selection.offset + SharedTripPageSize,
                      })
                    }
                  />
                )}
              </View>
            )}
          </>
        )}
        {state.kind !== 'loading' && state.kind !== 'error' && (
          <Action label="Refresh shared results" onPress={() => void load()} />
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}

function Action({
  label,
  onPress,
  expanded,
}: {
  label: string;
  onPress: () => void;
  expanded?: boolean;
}) {
  return (
    <FadePressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={ui.secondary}
      onPress={onPress}
    >
      <Text style={ui.secondaryText}>{label}</Text>
    </FadePressable>
  );
}

const styles = StyleSheet.create({
  driverRow: { flexDirection: 'row', alignItems: 'center' },
  driverCopy: { flex: 1, gap: 2 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: Radius.control,
    backgroundColor: Palette.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { color: Palette.teal, fontSize: 17, fontWeight: '800' },
  chevron: { color: Palette.textSecondary, fontSize: 23 },
  metricText: { textAlign: 'center' },
  metric: {
    flex: 1,
    minWidth: 115,
    justifyContent: 'center',
    gap: 3,
    padding: 12,
    backgroundColor: Palette.surface,
    borderRadius: Radius.control,
  },
});
