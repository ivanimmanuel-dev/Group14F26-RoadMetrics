import { useCallback, useRef, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSelectedDriverProfile } from './driver-profile-context';
import { ScreenSafeArea } from './screen-safe-area';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { progressPeriods, type calculateDrivingProgress, type ProgressDates } from '@/lib/driving-progress';
import type { DriverProfile } from '@/lib/auth';
import { loadOwnedDriverProgress } from '@/storage/cloud-driving-progress';

type Progress = ReturnType<typeof calculateDrivingProgress>;
function initialDates(): ProgressDates {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find(value => value.type === type)!.value;
  const endDate = `${part('year')}-${part('month')}-${part('day')}`;
  return { startDate: new Date(Date.parse(`${endDate}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10), endDate };
}
export default function DrivingProgressScreen() {
  const profile = useSelectedDriverProfile();
  const [draft, setDraft] = useState(initialDates);
  const [dates, setDates] = useState(draft);
  const [validation, setValidation] = useState('');
  const [revision, setRevision] = useState(0);
  function apply() {
    try { progressPeriods(draft); Keyboard.dismiss(); setValidation(''); setDates({ ...draft }); setRevision(value => value + 1); }
    catch (error) { setValidation(error instanceof Error ? error.message : 'Check the selected dates.'); }
  }
  return <ScreenSafeArea style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="always">
      <Link href="/" style={styles.link}>Back to Home</Link>
      <Link href="/trips" style={styles.link}>Back to Trips</Link>
      <Text accessibilityRole="header" style={styles.title}>Driving progress</Text>
      <Text style={styles.driver}>Driver: {profile.display_name}</Text>
      <Text>Choose inclusive dates in YYYY-MM-DD format. Dates use America/Toronto.</Text>
      <Text>Start date</Text>
      <TextInput accessibilityLabel="Progress start date" value={draft.startDate} autoCapitalize="none"
        placeholder="YYYY-MM-DD" placeholderTextColor={Palette.textSecondary} style={styles.input}
        onChangeText={startDate => setDraft(value => ({ ...value, startDate }))}
        returnKeyType="done" onSubmitEditing={apply} />
      <Text>End date</Text>
      <TextInput accessibilityLabel="Progress end date" value={draft.endDate} autoCapitalize="none"
        placeholder="YYYY-MM-DD" placeholderTextColor={Palette.textSecondary} style={styles.input}
        onChangeText={endDate => setDraft(value => ({ ...value, endDate }))}
        returnKeyType="done" onSubmitEditing={apply} />
      <Pressable accessibilityRole="button" style={styles.button} onPress={apply}><Text>Show progress</Text></Pressable>
      {(draft.startDate !== dates.startDate || draft.endDate !== dates.endDate) &&
        <Text accessibilityLiveRegion="polite">Dates changed. Tap Show progress or Done to apply them.</Text>}
      {!!validation && <Text accessibilityRole="alert" style={styles.error}>{validation}</Text>}
      <DriverProgress key={`${profile.account_id}:${profile.id}:${dates.startDate}:${dates.endDate}:${revision}`}
        profile={profile} dates={dates} />
    </ScrollView>
  </ScreenSafeArea>;
}
function DriverProgress({ profile, dates }: { profile: DriverProfile; dates: ProgressDates }) {
  const [result, setResult] = useState<Progress | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const refresh = useCallback(() => {
    const generation = ++request.current;
    setLoading(true); setResult(null); setMessage('');
    loadOwnedDriverProgress(profile.id, dates).then(value => { if (generation === request.current) setResult(value); })
      .catch(error => { if (generation === request.current) setMessage(error instanceof Error ? error.message : 'Progress could not load.'); })
      .finally(() => { if (generation === request.current) setLoading(false); });
    return () => { request.current++; };
  }, [profile.id, dates]);
  useFocusEffect(refresh);
  if (loading) return <View accessibilityLabel="Loading progress"><ActivityIndicator /><Text>Loading progress...</Text></View>;
  if (message) return <View style={styles.card}>
    <Text accessibilityRole="alert" style={styles.error}>{message}</Text>
    <Pressable accessibilityRole="button" style={styles.button} onPress={() => { refresh(); }}><Text>Retry progress</Text></Pressable>
  </View>;
  if (!result) return null;
  const reasons: Record<string, string> = { 'empty-period': 'A period has no trips, so a score comparison is unavailable.',
    'no-scored-trips': 'Both periods need real scored trips before scores can be compared.',
    'different-rules': 'The rule versions or settings differ, so these scores cannot be compared.' };
  return <>
    <Text>Comparison uses the preceding {result.selected.dayCount} calendar days.</Text>
    {result.comparisonUnavailableReason
      ? <Text>{reasons[result.comparisonUnavailableReason]}</Text>
      : <Text>Average score change: {result.averageScoreChange! > 0 ? '+' : ''}{result.averageScoreChange!.toFixed(1)} points</Text>}
    <Period title="Selected period" value={result.selected} />
    <Period title="Previous period" value={result.previous} />
    {!!result.undatedTripCount && <Text>{result.undatedTripCount} saved trips have no usable start date and are excluded from date periods.</Text>}
    <Text>Scores average available stored results. Test trips are excluded from driving measures. Coverage is weighted by analysed duration. Event totals are raw counts, not a rate or a safety rating.</Text>
    <Pressable accessibilityRole="button" style={styles.button} onPress={() => { refresh(); }}><Text>Refresh progress</Text></Pressable>
  </>;
}
function Period({ title, value }: { title: string; value: Progress['selected'] }) {
  const percent = (amount: number | null) => amount === null ? 'Unavailable' : `${(amount * 100).toFixed(1)}%`;
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.driver}>{title}</Text>
    <Text>{value.startDate} to {value.endDate}</Text>
    {value.status === 'empty' && <Text>No trips in this period.</Text>}
    {value.status === 'examples-only' && <Text>Only imported test data; no real driving results.</Text>}
    <Text>Trips: {value.tripCount} · Real trips: {value.realTripCount}</Text>
    <Text>Imported trips: {value.importedTripCount} · Test trips excluded: {value.exampleTripCount}</Text>
    <Text>Scored trips: {value.scoredTripCount}</Text>
    <Text>Average score: {value.averageScore === null ? 'Unavailable' : value.averageScore.toFixed(1)}</Text>
    <Text>Missing analysis: {value.missingAnalysisTripCount} · Insufficient data: {value.insufficientTripCount} · Invalid scores: {value.invalidScoreTripCount}</Text>
    <Text>Recorded duration: {value.recordedDurationSeconds.toFixed(1)} s · Unknown duration: {value.unknownDurationTripCount} trips</Text>
    <Text>Events ({value.analysedTripCount} analysed trips): {value.eventCounts
      ? `${value.eventCounts.acceleration} acceleration, ${value.eventCounts.braking} braking, ${value.eventCounts['speed-threshold']} speed-threshold`
      : 'Unavailable'}</Text>
    <Text>Route coverage: {percent(value.route.coverage)} ({value.route.tripCount} trips, {value.route.durationSeconds.toFixed(1)} s analysed)</Text>
    <Text>Speed coverage: {percent(value.speed.coverage)} ({value.speed.tripCount} trips, {value.speed.coveredSeconds.toFixed(1)} usable seconds)</Text>
    <Text>Rule versions: {value.ruleVersions.length ? value.ruleVersions.join(', ') : 'Unavailable'}</Text>
    {value.mixedRules && <Text>Different rule settings are included in this period.</Text>}
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 24, paddingBottom: 120, gap: 12 },
  title: { fontSize: 28, fontWeight: '700', color: Palette.text },
  driver: { fontSize: 19, fontWeight: '600', color: Palette.text },
  link: { paddingVertical: 10, color: Palette.teal },
  input: { minHeight: MinTouchTarget, padding: 12, borderColor: Palette.border, borderWidth: 1, borderRadius: Radius.control, color: Palette.text },
  button: { minHeight: MinTouchTarget, padding: 12, justifyContent: 'center', borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control },
  card: { padding: 16, gap: 10, borderRadius: Radius.card, backgroundColor: Palette.surface },
  error: { color: Palette.danger },
});
