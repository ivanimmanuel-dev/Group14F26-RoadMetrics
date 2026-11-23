import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ScreenSafeArea } from './screen-safe-area';
import { useSelectedDriverProfile } from './driver-profile-context';
import { FadePressable } from './trips/fade-pressable';
import { LoadingMessage, StateMessage } from './trips/state-message';
import { panelStyles as ui } from './panel-styles';
import { Palette, Radius } from '@/constants/palette';
import { formatLongDate } from '@/lib/trip-format';
import type { ProgressDates } from '@/lib/driving-progress';
import {
  loadStaffActivity,
  StaffAccessDeniedError,
  validateStaffDates,
  type StaffActivity,
} from '@/storage/cloud-staff-activity';

type Range = 7 | 30 | 'custom';
function recentDates(days: number): ProgressDates {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((value) => value.type === type)!.value;
  const endDate = `${part('year')}-${part('month')}-${part('day')}`;
  return {
    startDate: new Date(Date.parse(`${endDate}T00:00:00Z`) - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10),
    endDate,
  };
}
function periodLabel(dates: ProgressDates) {
  const date = (value: string) => formatLongDate(value + 'T00:00:00Z', { timeZone: 'UTC' });
  return dates.startDate === dates.endDate
    ? date(dates.startDate)
    : `${date(dates.startDate)} - ${date(dates.endDate)}`;
}
export default function StaffActivityScreen() {
  const profile = useSelectedDriverProfile();
  return <StaffForm key={profile.account_id} owner={profile.account_id} />;
}
function StaffForm({ owner }: { owner: string }) {
  const [dates, setDates] = useState(() => recentDates(7));
  const [draft, setDraft] = useState(dates);
  const [range, setRange] = useState<Range>(7);
  const [customOpen, setCustomOpen] = useState(false);
  const [validation, setValidation] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  function selectRange(next: Range) {
    setValidation('');
    if (next === 'custom') {
      setDraft(dates);
      setCustomOpen(!customOpen);
      return;
    }
    Keyboard.dismiss();
    setCustomOpen(false);
    setRange(next);
    setDates(recentDates(next));
  }
  function apply() {
    try {
      validateStaffDates(draft);
      Keyboard.dismiss();
      setValidation('');
      setRange('custom');
      setCustomOpen(false);
      setDates({ ...draft });
      refresh();
    } catch (error) {
      setValidation(error instanceof Error ? error.message : 'Check the selected dates.');
    }
  }
  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={[ui.screen, ui.tabBackground]}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <View accessibilityRole="tablist" style={styles.ranges}>
          {([7, 30, 'custom'] as const).map((value) => {
            const selected = (customOpen ? 'custom' : range) === value;
            return (
              <FadePressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => selectRange(value)}
                style={[styles.range, selected && styles.selectedRange]}
              >
                <Text style={[styles.rangeText, selected && styles.selectedText]}>
                  {value === 'custom' ? 'Custom' : `Last ${value} days`}
                </Text>
              </FadePressable>
            );
          })}
        </View>
        {customOpen && (
          <View style={ui.card}>
            <View style={styles.dateFields}>
              <View style={styles.dateField}>
                <Text style={ui.label}>Start date</Text>
                <TextInput
                  accessibilityLabel="Activity start date"
                  style={ui.input}
                  value={draft.startDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Palette.textSecondary}
                  onChangeText={(startDate) => setDraft((value) => ({ ...value, startDate }))}
                  autoCapitalize="none"
                  returnKeyType="done"
                  onSubmitEditing={apply}
                />
              </View>
              <View style={styles.dateField}>
                <Text style={ui.label}>End date</Text>
                <TextInput
                  accessibilityLabel="Activity end date"
                  style={ui.input}
                  value={draft.endDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Palette.textSecondary}
                  onChangeText={(endDate) => setDraft((value) => ({ ...value, endDate }))}
                  autoCapitalize="none"
                  returnKeyType="done"
                  onSubmitEditing={apply}
                />
              </View>
            </View>
            {!!validation && (
              <Text accessibilityRole="alert" style={styles.notice}>
                {validation}
              </Text>
            )}
            <FadePressable accessibilityRole="button" style={ui.primary} onPress={apply}>
              <Text style={ui.primaryText}>Apply dates</Text>
            </FadePressable>
          </View>
        )}
        <Text style={styles.period}>{periodLabel(dates)}</Text>
        <ActivityResults
          key={`${owner}:${dates.startDate}:${dates.endDate}:${revision}`}
          owner={owner}
          dates={dates}
          refresh={refresh}
        />
      </ScrollView>
    </ScreenSafeArea>
  );
}
function ActivityResults({
  owner,
  dates,
  refresh,
}: {
  owner: string;
  dates: ProgressDates;
  refresh: () => void;
}) {
  const [result, setResult] = useState<StaffActivity | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setStatus('loading');
      setResult(null);
      loadStaffActivity(owner, dates)
        .then((value) => {
          if (active) {
            setResult(value);
            setStatus('ready');
          }
        })
        .catch((error) => {
          if (active) setStatus(error instanceof StaffAccessDeniedError ? 'denied' : 'error');
        });
      return () => {
        active = false;
        setResult(null);
        setStatus('loading');
      };
    }, [owner, dates]),
  );
  if (status === 'loading') return <LoadingMessage label="Loading activity" />;
  if (status === 'denied')
    return (
      <StateMessage
        title="Staff access required"
        centered
        message="Sign in with a staff account to view activity."
        actionLabel="Retry activity"
        onAction={refresh}
      />
    );
  if (status !== 'ready' || !result)
    return (
      <View style={styles.errorState}>
        <Text accessibilityRole="header" style={styles.stateTitle}>
          Could not load activity
        </Text>
        <Text accessibilityRole="alert" style={styles.stateBody}>
          Check your connection and retry.
        </Text>
        <FadePressable accessibilityRole="button" style={ui.primary} onPress={refresh}>
          <Text style={ui.primaryText}>Retry activity</Text>
        </FadePressable>
      </View>
    );
  return (
    <>
      {result.trips === 0 && <Text style={styles.empty}>No saved activity in this period.</Text>}
      <View style={styles.tiles}>
        <Metric label="Trips saved" value={result.trips} />
        <Metric label="Recorded" value={result.recordedTrips} />
        <Metric label="Imported" value={result.importedTrips} />
        <Metric label="Analyses completed" value={result.completeAnalyses} />
      </View>
      {result.exampleTrips > 0 && (
        <Text style={styles.footnote}>
          Includes {result.exampleTrips} example {result.exampleTrips === 1 ? 'import' : 'imports'}.
        </Text>
      )}
      <View style={styles.statusCard}>
        <Text accessibilityRole="header" style={ui.section}>
          Analysis status
        </Text>
        <StatusRow label="Pending reports" value={result.reportedPendingTrips} />
        <StatusRow label="Failed reports" value={result.reportedFailedTrips} warning />
        <StatusRow label="No status report" value={result.unreportedTrips} warning />
        <View style={styles.divider} />
        <StatusRow label="Insufficient data" value={result.insufficientAnalyses} />
        <StatusRow label="No saved analysis" value={result.missingAnalyses} />
        {result.trips > 0 && (
          <Text style={styles.footnote}>Statuses may update when devices reconnect.</Text>
        )}
      </View>
      <FadePressable accessibilityRole="button" style={ui.primary} onPress={refresh}>
        <Text style={ui.primaryText}>Refresh activity</Text>
      </FadePressable>
    </>
  );
}
function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.tile}>
      <Text style={styles.number}>{value.toLocaleString()}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}
function StatusRow({
  label,
  value,
  warning = false,
}: {
  label: string;
  value: number;
  warning?: boolean;
}) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.statusRow}>
      <Text style={styles.statusLabel}>{label}</Text>
      <View style={[styles.countPill, warning && value > 0 && styles.warningPill]}>
        <Text style={[styles.count, warning && value > 0 && styles.warningCount]}>
          {value.toLocaleString()}
        </Text>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  ranges: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    padding: 4,
    borderRadius: Radius.control,
    gap: 3,
  },
  range: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderRadius: Radius.control - 4,
  },
  rangeText: { color: Palette.textSecondary, fontSize: 13, fontWeight: '500', textAlign: 'center' },
  selectedRange: { backgroundColor: Palette.background },
  selectedText: { color: Palette.text, fontWeight: '700' },
  dateFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  dateField: { flexGrow: 1, flexBasis: 135, gap: 7 },
  period: { color: Palette.textSecondary, textAlign: 'center', fontSize: 13, lineHeight: 20 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 120,
    padding: 16,
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  number: { color: Palette.text, fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  metricLabel: {
    color: Palette.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
  statusCard: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
    padding: 16,
    gap: 14,
    backgroundColor: Palette.background,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 30 },
  statusLabel: { flex: 1, color: Palette.textSecondary, fontSize: 14 },
  countPill: {
    minWidth: 36,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    alignItems: 'center',
  },
  count: { color: Palette.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  warningPill: { backgroundColor: Palette.amberSoft },
  warningCount: { color: Palette.amber },
  divider: { height: 1, backgroundColor: Palette.border },
  footnote: { color: Palette.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  notice: {
    color: Palette.amber,
    backgroundColor: Palette.amberSoft,
    padding: 12,
    borderRadius: 12,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 19,
  },
  empty: {
    color: Palette.textSecondary,
    backgroundColor: Palette.background,
    borderRadius: 14,
    padding: 16,
    textAlign: 'center',
    fontSize: 14,
  },
  errorState: { backgroundColor: Palette.amberSoft, borderRadius: 18, padding: 20, gap: 12 },
  stateTitle: { color: Palette.text, fontWeight: '700', fontSize: 18, textAlign: 'center' },
  stateBody: { color: Palette.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
