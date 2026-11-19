import { useEffect, useRef, useState } from 'react';
import { Link } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useDriverProfileActions, useSelectedDriverProfile } from './driver-profile-context';
import { ScreenSafeArea } from './screen-safe-area';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';
import type { DriverProfile } from '@/lib/auth';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';

export default function DriverProfileManager() {
  const selected = useSelectedDriverProfile();
  const select = useDriverProfileActions();
  const [profiles, setProfiles] = useState<DriverProfile[]>([]);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<DriverProfile | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  const working = useRef(false);
  useEffect(() => {
    mounted.current = true;
    cloudDriverProfiles.list().then(rows => { if (mounted.current) setProfiles(rows); })
      .catch(error => { if (mounted.current) setMessage(error.message); })
      .finally(() => { if (mounted.current) setLoading(false); });
    return () => { mounted.current = false; };
  }, []);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true); setMessage('');
    try { await action(); }
    catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : String(error)); }
    finally { working.current = false; if (mounted.current) setBusy(false); }
  }
  async function save() {
    const result = editing ? await cloudDriverProfiles.rename(editing.id, name) : await cloudDriverProfiles.create(name);
    if (!mounted.current) return;
    setProfiles(rows => editing ? rows.map(row => row.id === result.id ? result : row) : [...rows, result]);
    if (result.id === selected.id) await select?.(result);
    if (mounted.current) { setName(''); setEditing(null); setMessage('Driver profile saved.'); }
  }
  return <ScreenSafeArea style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Link href="/" style={styles.link}>Back to Home</Link>
      <Link href="/trips" style={styles.link}>Back to Trips</Link>
      <Link href="/trips/sharing" style={styles.link}>Manage sharing</Link>
      <Text accessibilityRole="header" style={styles.title}>Driver profiles</Text>
      <Text>Choose who is driving. End and save the current trip before switching drivers.</Text>
      {loading && <Text>Loading profiles...</Text>}
      {profiles.map(profile => <View key={profile.id} style={styles.card}>
        <Text style={styles.name}>{profile.display_name}</Text>
        {profile.id === selected.id ? <Text>Selected driver</Text> : <Pressable accessibilityRole="button"
          disabled={busy || !select} style={styles.button} onPress={() => void run(async () => { await select?.(profile); })}>
          <Text>Select {profile.display_name}</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" disabled={busy} style={styles.button}
          onPress={() => { setEditing(profile); setName(profile.display_name); setMessage(''); }}>
          <Text>Rename {profile.display_name}</Text>
        </Pressable>
      </View>)}
      <Text accessibilityRole="header" style={styles.name}>{editing ? 'Rename driver' : 'Create driver'}</Text>
      <TextInput accessibilityLabel="Driver name" value={name} onChangeText={setName}
        editable={!busy} placeholder="Driver name" style={styles.input} autoCapitalize="words" />
      <Pressable accessibilityRole="button" disabled={busy || loading} style={styles.button} onPress={() => void run(save)}>
        <Text>{busy ? 'Saving...' : editing ? 'Save name' : 'Create profile'}</Text>
      </Pressable>
      {editing && <Pressable accessibilityRole="button" disabled={busy} style={styles.button}
        onPress={() => { setEditing(null); setName(''); }}><Text>Cancel rename</Text></Pressable>}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      <Pressable accessibilityRole="button" disabled={busy || loading} style={styles.button} onPress={() => void run(async () => {
        const rows = await cloudDriverProfiles.list(); if (mounted.current) setProfiles(rows);
      })}><Text>Refresh profiles</Text></Pressable>
    </ScrollView>
  </ScreenSafeArea>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.background },
  content: { padding: 24, paddingBottom: 120, gap: 16 },
  title: { fontSize: 28, fontWeight: '700', color: Palette.text },
  name: { fontSize: 18, fontWeight: '600', color: Palette.text },
  link: { paddingVertical: 12, color: Palette.teal },
  card: { padding: 16, borderRadius: Radius.card, backgroundColor: Palette.surface, gap: 8 },
  button: { minHeight: MinTouchTarget, justifyContent: 'center', padding: 12,
    borderWidth: 1, borderColor: Palette.border, borderRadius: Radius.control },
  input: { minHeight: MinTouchTarget, padding: 12, borderWidth: 1, borderColor: Palette.border,
    borderRadius: Radius.control, color: Palette.text, backgroundColor: Palette.surface },
});
