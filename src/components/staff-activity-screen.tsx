import { useCallback, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ScreenSafeArea } from './screen-safe-area';
import { useSelectedDriverProfile } from './driver-profile-context';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import type { ProgressDates } from '@/lib/driving-progress';
import { loadStaffActivity, StaffAccessDeniedError, validateStaffDates, type StaffActivity } from '@/storage/cloud-staff-activity';

function initialDates(): ProgressDates {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find(value => value.type === type)!.value;
  const endDate = `${part('year')}-${part('month')}-${part('day')}`;
  return { startDate: new Date(Date.parse(`${endDate}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10), endDate };
}
export default function StaffActivityScreen() {
  const profile = useSelectedDriverProfile();
  return <StaffForm key={profile.account_id} owner={profile.account_id} />;
}
function StaffForm({ owner }: { owner: string }) {
  const [draft, setDraft] = useState(initialDates);
  const [dates, setDates] = useState(draft);
  const [validation, setValidation] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);
  function apply() {
    try { validateStaffDates(draft); Keyboard.dismiss(); setValidation(''); setDates({ ...draft }); refresh(); }
    catch (error) { setValidation(error instanceof Error ? error.message : 'Check the selected dates.'); }
  }
  return <ScreenSafeArea style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="always">
      <Link href="/" style={styles.link}>Back to Home</Link>
      <Text accessibilityRole="header" style={styles.title}>Staff activity</Text>
      <Text>Saved activity across accounts. Choose inclusive dates in YYYY-MM-DD format, using America/Toronto.</Text>
      <Text>Start date</Text>
      <TextInput accessibilityLabel="Activity start date" style={styles.input} value={draft.startDate}
        onChangeText={startDate => setDraft(value => ({ ...value, startDate }))} autoCapitalize="none"
        returnKeyType="done" onSubmitEditing={apply} />
      <Text>End date</Text>
      <TextInput accessibilityLabel="Activity end date" style={styles.input} value={draft.endDate}
        onChangeText={endDate => setDraft(value => ({ ...value, endDate }))} autoCapitalize="none"
        returnKeyType="done" onSubmitEditing={apply} />
      <Pressable accessibilityRole="button" style={styles.button} onPress={apply}><Text>Show activity</Text></Pressable>
      {(draft.startDate !== dates.startDate || draft.endDate !== dates.endDate) && <Text>Dates changed. Tap Show activity or Done to apply them.</Text>}
      {!!validation && <Text accessibilityRole="alert" style={styles.error}>{validation}</Text>}
      <ActivityResults key={`${owner}:${dates.startDate}:${dates.endDate}:${revision}`} owner={owner} dates={dates} refresh={refresh} />
    </ScrollView>
  </ScreenSafeArea>;
}
function ActivityResults({ owner, dates, refresh }: { owner: string; dates: ProgressDates; refresh: () => void }) {
  const [result, setResult] = useState<StaffActivity | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
  useFocusEffect(useCallback(() => {
    let active = true;
    setStatus('loading'); setResult(null);
    loadStaffActivity(owner, dates).then(value => { if (active) { setResult(value); setStatus('ready'); } })
      .catch(error => { if (active) setStatus(error instanceof StaffAccessDeniedError ? 'denied' : 'error'); });
    return () => { active = false; setResult(null); setStatus('loading'); };
  }, [owner, dates]));
  if (status === 'loading') return <View accessibilityLabel="Loading activity"><ActivityIndicator /><Text>Loading activity...</Text></View>;
  if (status !== 'ready' || !result) return <View style={styles.card}>
    <Text accessibilityRole="alert">{status === 'denied' ? 'Staff access is required to view activity.' : 'Activity is unavailable. Check your connection and try again.'}</Text>
    <Pressable accessibilityRole="button" style={styles.button} onPress={refresh}><Text>Retry activity</Text></Pressable>
  </View>;
  return <>
    <Text accessibilityRole="header" style={styles.heading}>Selected period</Text>
    <Text>{result.startDate} to {result.endDate} (America/Toronto)</Text>
    {result.trips === 0 && <Text>No saved activity in this period.</Text>}
    <View style={styles.card}>
      <Text style={styles.heading}>Saved trips: {result.trips}</Text>
      <Text>Recorded trips: {result.recordedTrips}</Text><Text>Imported trips: {result.importedTrips}</Text>
      <Text>Included example trips: {result.exampleTrips}</Text>
      <Text>Completed analyses: {result.completeAnalyses}</Text><Text>Insufficient analyses: {result.insufficientAnalyses}</Text>
      <Text>Missing saved analysis: {result.missingAnalyses}</Text>
    </View>
    <View style={styles.card}>
      <Text style={styles.heading}>Latest received attempt reports</Text>
      <Text>Reported pending trips: {result.reportedPendingTrips}</Text>
      <Text>Reported failed trips: {result.reportedFailedTrips}</Text>
      <Text>Trips without reports: {result.unreportedTrips}</Text>
      {result.failedTrips === null && <Text accessibilityRole="alert">Failure reporting is incomplete. An overall failure count is unavailable.</Text>}
      <Text>Reports may be delayed or missing. They describe the latest received attempt for each selected trip, not every attempt. A retry replaces the prior report; an older saved analysis can remain.</Text>
    </View>
    <Text>Counts use saved trips starting in the selected period, including example imports. No routes or driver details are shown.</Text>
    <Pressable accessibilityRole="button" style={styles.button} onPress={refresh}><Text>Refresh activity</Text></Pressable>
  </>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 24, paddingBottom: 120, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
  title: { fontSize: 28, fontWeight: '700', color: Palette.text },
  heading: { fontSize: 19, fontWeight: '600', color: Palette.text },
  link: { paddingVertical: 10, color: Palette.teal },
  input: { minHeight: MinTouchTarget, padding: 12, borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control, color: Palette.text },
  button: { minHeight: MinTouchTarget, padding: 12, justifyContent: 'center', borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control },
  card: { padding: 16, gap: 10, backgroundColor: Palette.surface, borderRadius: Radius.card },
  error: { color: Palette.danger },
});
