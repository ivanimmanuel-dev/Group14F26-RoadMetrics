import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import { cloudViewerGrants, type ViewerGrant, type ViewerScope } from '@/storage/cloud-viewer-grants';

function scopeLabel(scope: ViewerScope) {
  return scope === 'summary' ? 'Summaries only' : 'Summaries and routes';
}

export default function SharingScreen() {
  const profile = useSelectedDriverProfile();
  return <DriverSharing key={profile.id} profileId={profile.id} driverName={profile.display_name} />;
}

function DriverSharing({ profileId, driverName }: { profileId: string; driverName: string }) {
  const [email, setEmail] = useState('');
  const [scope, setScope] = useState<ViewerScope>('summary');
  const [grants, setGrants] = useState<ViewerGrant[] | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const focused = useRef(false);
  const request = useRef(0);
  const working = useRef(false);

  const refresh = useCallback(async () => {
    const generation = ++request.current;
    setLoading(true);
    setError('');
    try {
      const rows = await cloudViewerGrants.list(profileId);
      if (request.current === generation) setGrants(rows);
    } catch (failure) {
      if (request.current === generation) {
        setGrants(null);
        setError(failure instanceof Error ? failure.message : 'Could not load viewers.');
      }
    } finally {
      if (request.current === generation) setLoading(false);
    }
  }, [profileId]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    setConfirmRevoke(null);
    void refresh();
    return () => {
      focused.current = false;
      request.current++;
    };
  }, [refresh]));

  async function save(action: () => Promise<void>, success: string) {
    if (working.current) return;
    working.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await action();
      if (focused.current) {
        setMessage(success);
        await refresh();
      }
    } catch (failure) {
      if (focused.current) setError(failure instanceof Error ? failure.message : 'Could not update sharing.');
    } finally {
      working.current = false;
      setSaving(false);
    }
  }

  function grantAccess() {
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setMessage('');
      setError('Enter the viewer’s email address.');
      return;
    }
    void save(async () => {
      await cloudViewerGrants.grant(profileId, address, scope);
      setEmail('');
    }, 'Viewer access saved.');
  }

  return <ScreenSafeArea style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Link href="/trips/profiles" style={styles.link}>Back to Driver Profiles</Link>
      <Text accessibilityRole="header" style={styles.title}>Sharing for {driverName}</Text>
      <TextInput accessibilityLabel="Viewer email" value={email} onChangeText={setEmail}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!saving}
        placeholder="Viewer email" placeholderTextColor={Palette.textSecondary} style={styles.control} />
      {(['summary', 'summary_and_route'] as const).map(choice =>
        <Pressable key={choice} accessibilityRole="radio" accessibilityState={{ checked: scope === choice }}
          disabled={saving} style={[styles.control, scope === choice && styles.selected]} onPress={() => setScope(choice)}>
          <Text style={styles.text}>{scopeLabel(choice)}</Text>
        </Pressable>
      )}
      <Pressable accessibilityRole="button" disabled={saving || loading} style={styles.control} onPress={grantAccess}>
        <Text style={styles.text}>Grant access</Text>
      </Pressable>
      {saving && <Text accessibilityLiveRegion="polite">Saving sharing changes…</Text>}
      {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

      <Text accessibilityRole="header" style={styles.heading}>Current viewers</Text>
      {loading ? <Text>Loading viewers…</Text> : grants === null ?
        <Pressable accessibilityRole="button" disabled={saving} style={styles.control} onPress={() => void refresh()}>
          <Text style={styles.text}>Retry loading viewers</Text>
        </Pressable> : grants.length === 0 ? <Text>No viewers yet.</Text> : grants.map(grant => {
          const next = grant.scope === 'summary' ? 'summary_and_route' : 'summary';
          return <View key={grant.id} style={styles.card}>
            <Text style={styles.heading}>{grant.viewer_email}</Text>
            <Text>{scopeLabel(grant.scope)}</Text>
            {confirmRevoke === grant.id ? <>
              <Text>Remove access for {grant.viewer_email}?</Text>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.control}
                onPress={() => void save(async () => {
                  await cloudViewerGrants.revoke(profileId, grant.id);
                  setConfirmRevoke(null);
                }, 'Viewer access removed.')}>
                <Text style={styles.error}>Confirm removal</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.control}
                onPress={() => setConfirmRevoke(null)}><Text style={styles.text}>Cancel</Text></Pressable>
            </> : <>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.control}
                onPress={() => void save(
                  () => cloudViewerGrants.changeScope(profileId, grant.id, next),
                  'Viewer scope updated.',
                )}><Text style={styles.text}>Change to {scopeLabel(next).toLowerCase()}</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={saving} style={styles.control}
                onPress={() => setConfirmRevoke(grant.id)}><Text style={styles.error}>Remove access</Text></Pressable>
            </>}
          </View>;
        })}
    </ScrollView>
  </ScreenSafeArea>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 24, paddingBottom: 120, gap: 12 },
  title: { color: Palette.text, fontSize: 28, fontWeight: '700' },
  heading: { color: Palette.text, fontSize: 18, fontWeight: '600' },
  text: { color: Palette.text },
  link: { paddingVertical: 12, color: Palette.teal },
  card: { backgroundColor: Palette.surface, borderRadius: Radius.card, padding: 16, gap: 8 },
  selected: { backgroundColor: Palette.tealSoft, borderColor: Palette.teal },
  control: { minHeight: MinTouchTarget, justifyContent: 'center', padding: 12,
    borderColor: Palette.border, borderWidth: 1, borderRadius: Radius.control, color: Palette.text },
  error: { color: Palette.danger },
});
