import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { DrivingEventList } from '@/components/trips/driving-event-list';
import ScoreRing from '@/components/trips/score-ring';
import { TripAnalysisStatus } from '@/components/trips/trip-analysis-status';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import { insufficientDataMessage } from '@/lib/analysis-format';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import { loadTripAnalysis, type TripAnalysisView } from '@/lib/trip-analysis';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { cloudTrips } from '@/storage/cloud-trips';
import type { TripAnalysis } from '@/types/driving-analysis';

type ScreenState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'no-analysis' }
  | { kind: 'error' }
  | { kind: 'ready'; view: TripAnalysisView };

export default function DrivingAnalysisScreen() {
  const { tripId, driverProfileId } = useLocalSearchParams<{
    tripId: string;
    driverProfileId: string;
  }>();
  return (
    <AnalysisContent
      key={`${driverProfileId}:${tripId}`}
      tripId={tripId}
      profileId={driverProfileId}
    />
  );
}

function AnalysisContent({ tripId, profileId }: { tripId: string; profileId: string }) {
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadTripAnalysis(cloudTrips.getTrip, cloudTripAnalysis.getAnalysis, profileId, tripId)
        .then((view) => {
          if (active) setState(view ? { kind: 'ready', view } : { kind: 'no-analysis' });
        })
        .catch((error) => {
          if (active)
            setState({ kind: error instanceof SavedTripNotFoundError ? 'missing' : 'error' });
        });
      return () => {
        active = false;
      };
      // Retry changes the callback so the focused screen starts a new load.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profileId, tripId, attempt]),
  );

  const retry = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, state.kind === 'ready' && styles.readyContent]}
      >
        {state.kind === 'loading' ? <LoadingMessage label="Loading analysis" /> : null}
        {state.kind === 'missing' ? (
          <StateMessage
            title="Trip not available"
            message="This trip may have been deleted or belong to another account."
          />
        ) : null}
        {state.kind === 'no-analysis' ? (
          <>
            <TripAnalysisStatus profileId={profileId} tripId={tripId} onAnalysisSaved={retry} />
            <Pressable
              accessibilityRole="button"
              style={styles.backButton}
              onPress={() => {
                if (router.canGoBack()) router.back();
                else
                  router.replace({
                    pathname: '/trips/[tripId]',
                    params: { tripId, driverProfileId: profileId },
                  });
              }}
            >
              <Text style={styles.backLabel}>Back to Trip Details</Text>
            </Pressable>
          </>
        ) : null}
        {state.kind === 'error' ? (
          <StateMessage
            isError
            title="Analysis could not be loaded"
            message="Check your connection and try again."
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {state.kind === 'ready' ? <Analysis analysis={state.view.analysis} /> : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}

function Analysis({ analysis }: { analysis: TripAnalysis }) {
  return (
    <>
      {analysis.status === 'complete' ? (
        <View style={styles.scoreCard}>
          <ScoreRing score={analysis.score} maximum={analysis.policy.maximumScore} />
        </View>
      ) : (
        <View accessibilityRole="alert" style={[styles.scoreCard, styles.unavailableCard]}>
          <View style={styles.noticeIcon}>
            <Text style={styles.noticeMark} aria-hidden>
              !
            </Text>
          </View>
          <Text accessibilityRole="header" style={styles.noticeTitle}>
            Score unavailable
          </Text>
          <Text style={styles.noticeBody}>{insufficientDataMessage(analysis)}</Text>
        </View>
      )}
      <DrivingEventList analysis={analysis} />
    </>
  );
}

const styles = StyleSheet.create({
  backButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  backLabel: { color: Palette.teal, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: Palette.background },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    padding: 20,
    paddingBottom: 24,
    gap: 14,
  },
  readyContent: { flexGrow: 1 },
  scoreCard: {
    minHeight: 216,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    borderRadius: Radius.card,
  },
  unavailableCard: { backgroundColor: Palette.amberSoft, gap: 10 },
  noticeIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Palette.amber,
  },
  noticeMark: { fontSize: 22, fontWeight: '700', color: Palette.amber },
  noticeTitle: { fontSize: 20, fontWeight: '700', color: Palette.amber, textAlign: 'center' },
  noticeBody: {
    fontSize: 14,
    lineHeight: 20,
    color: Palette.amber,
    textAlign: 'center',
    maxWidth: 290,
  },
});
