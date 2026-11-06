import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Button, ScrollView, Text, TextInput, View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { getCurrentDriverProfile, signOut } from '@/lib/auth';

export default function AuthGate({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (active) { const nextUserId = session?.user.id ?? null; setReadyFor(current => current === nextUserId ? current : null); setUserId(nextUserId); }
      },
    );
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(error.message);
      setUserId(data.session?.user.id ?? null);
    }).catch((error) => {
      if (!active) return;
      setMessage(String(error));
      setUserId(null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;

    if (userId) {
      getCurrentDriverProfile().then(() => {
        if (active) setReadyFor(userId ?? null);
      }).catch((error) => {
        if (active) setMessage(error.message);
      });
    }
    return () => { active = false; };
  }, [userId, attempt]);

  async function authenticate(register: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const credentials = { email: email.trim(), password };
      const result = register
        ? await supabase.auth.signUp(credentials)
        : await supabase.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      setPassword('');
      if (register && !result.data.session) {
        setMessage('Check your email to confirm, then sign in.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await signOut();
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  if (userId === undefined) {
    return <ActivityIndicator style={{ flex: 1 }} />;
  }

  if (userId && readyFor === userId) {
    return (
      <View key={userId} style={{ flex: 1, paddingTop: 32 }}>
        <Button title="Sign out" onPress={logout} />
        {children}
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1, justifyContent: 'center',
        padding: 24, gap: 16, backgroundColor: '#fff',
      }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={{ fontSize: 28, color: '#111' }}>RoadMetrics</Text>
      {userId ? (
        <>
          <Text>{message || 'Preparing your driver profile...'}</Text>
          <Button title="Retry" onPress={() => setAttempt(n => n + 1)} />
          <Button title="Sign out" onPress={logout} />
        </>
      ) : (
        <>
          <TextInput
            placeholder="Email"
            accessibilityLabel="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            style={{ borderWidth: 1, padding: 12, color: '#111' }}
          />
          <TextInput
            placeholder="Password"
            accessibilityLabel="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            style={{ borderWidth: 1, padding: 12, color: '#111' }}
          />
          <Button
            title={busy ? 'Please wait...' : 'Sign in'}
            disabled={busy || !email.trim() || !password}
            onPress={() => authenticate(false)}
          />
          <Button
            title="Create account"
            disabled={busy || !email.trim() || !password}
            onPress={() => authenticate(true)}
          />
          {!!message && <Text style={{ color: '#111' }}>{message}</Text>}
        </>
      )}
    </ScrollView>
  );
}
