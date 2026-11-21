import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ScreenSafeArea } from '@/components/screen-safe-area';
import { DrivingEventList } from '@/components/trips/driving-event-list';
import ScoreRing from '@/components/trips/score-ring';
import { LoadingMessage, StateMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import {
  EVENT_LABELS,
  eventCountLabel,
  formatCoverage,
  formatDeduction,
  insufficientDataMessage,
  totalDeducted,
} from '@/lib/analysis-format';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import { formatDuration, formatLongDate } from '@/lib/trip-format';
import { tripTitle } from '@/lib/trip-history';
import { loadTripAnalysis, type TripAnalysisView } from '@/lib/trip-analysis';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { cloudTrips } from '@/storage/cloud-trips';

type ScreenState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'no-analysis' }
  | { kind: 'error' }
  | { kind: 'ready'; view: TripAnalysisView };

export default function DrivingAnalysisScreen() {
  const { tripId, driverProfileId } = useLocalSearchParams<{ tripId: string; driverProfileId: string }>();
  return <AnalysisContent key={`${driverProfileId}:${tripId}`} tripId={tripId} profileId={driverProfileId} />;
}

function AnalysisContent({ tripId, profileId }: { tripId: string; profileId: string }) {
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setState({ kind: 'loading' });
    loadTripAnalysis(cloudTrips.getTrip, cloudTripAnalysis.getAnalysis, profileId, tripId)
      .then(view => { if (active) setState(view ? { kind: 'ready', view } : { kind: 'no-analysis' }); })
      .catch(error => {
        if (active) setState({ kind: error instanceof SavedTripNotFoundError ? 'missing' : 'error' });
      });
    return () => { active = false; setState({ kind: 'loading' }); };
  // Retry changes the callback so the focused screen starts a new load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, tripId, attempt]));

  function retry() {
    setState({ kind: 'loading' });
    setAttempt(value => value + 1);
  }

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {state.kind === 'loading' ? <LoadingMessage label="Loading analysis" /> : null}
        {state.kind === 'missing' ? (
          <StateMessage
            title="Trip not available"
            message="This trip does not exist, or you do not have access to it. Go back to choose another trip."
          />
        ) : null}
        {state.kind === 'no-analysis' ? (
          <StateMessage
            title="No saved analysis"
            message="Go to Trip Details to check the analysis status or start analysis for this trip."
            actionLabel="Back to Trip Details"
            onAction={() => {
              if (router.canGoBack()) router.back();
              else router.replace({ pathname: '/trips/[tripId]', params: { tripId, driverProfileId: profileId } });
            }}
          />
        ) : null}
        {state.kind === 'error' ? (
          <StateMessage
            isError
            title="Analysis could not be loaded"
            message="The analysis for this trip could not be opened. Try again, or go back to the trip."
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {state.kind === 'ready' ? <Analysis view={state.view} /> : null}
      </ScrollView>
    </ScreenSafeArea>
  );
}

function Analysis({ view }: { view: TripAnalysisView }) {
  const { trip, analysis } = view;
  const heading = trip.isExample ? 'Example trip' : trip.startedAt ? tripTitle(trip.startedAt) : 'Trip';

  return (
    <>
      <Text style={styles.date}>
        {trip.startedAt ? `${formatLongDate(trip.startedAt)} · ${heading}` : heading}
      </Text>

      <ScoreRing score={analysis.score} maximum={analysis.policy.maximumScore} />
      <Text style={styles.summary}>
        {formatDuration(analysis.durationSeconds)} · {formatCoverage(analysis.speedCoverage)}
      </Text>

      {analysis.status === 'complete' ? (
        <>
          <Text accessibilityRole="header" style={styles.section}>What shaped this score</Text>
          {analysis.deductions.map(deduction => (
            <View key={deduction.kind} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{EVENT_LABELS[deduction.kind]}</Text>
                <Text style={styles.rowMeta}>{eventCountLabel(deduction.eventCount)}</Text>
              </View>
              <Text style={[styles.points, deduction.deductedPoints > 0 && styles.pointsLost]}>
                {formatDeduction(deduction.deductedPoints)}
              </Text>
            </View>
          ))}
          <View style={styles.total}>
            <Text style={styles.totalText}>
              {analysis.policy.maximumScore} starting points - {totalDeducted(analysis.deductions)} event points
            </Text>
          </View>
        </>
      ) : (
        <View accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.noticeTitle}>Score unavailable</Text>
          <Text style={styles.noticeBody}>{insufficientDataMessage(analysis)}</Text>
        </View>
      )}

      <DrivingEventList events={analysis.events} />

      <Text style={styles.rules}>
        Scoring rules {analysis.policy.version}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 16, gap: 12 },
  date: { fontSize: 14, color: Palette.textSecondary },
  summary: { fontSize: 14, color: Palette.textSecondary, textAlign: 'center' },
  section: { fontSize: 18, fontWeight: '700', color: Palette.text, marginTop: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: Palette.text },
  rowMeta: { fontSize: 13, color: Palette.textSecondary },
  points: { fontSize: 18, fontWeight: '700', color: Palette.text },
  pointsLost: { color: Palette.amber },
  total: { padding: 14, borderRadius: Radius.card, backgroundColor: Palette.tealSoft },
  totalText: { fontSize: 14, fontWeight: '600', color: Palette.teal },
  notice: { backgroundColor: Palette.amberSoft, borderRadius: Radius.card, padding: 16, gap: 4 },
  noticeTitle: { fontSize: 15, fontWeight: '700', color: Palette.amber },
  noticeBody: { fontSize: 14, lineHeight: 20, color: Palette.amber },
  rules: { fontSize: 12, color: Palette.textSecondary, textAlign: 'center', marginTop: 8 },
});
