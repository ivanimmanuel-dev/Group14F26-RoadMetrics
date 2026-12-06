import { stopActiveRecording } from '@/lib/recording-lifecycle';
import AnalysisReportSync from './analysis-report-sync';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import {
  getCurrentDriverProfile,
  selectDriverProfile,
  signOut,
  type DriverProfile,
} from '@/lib/auth';
import { MinTouchTarget, Palette, Radius } from '@/constants/palette';
import {
  DriverProfileActionsProvider,
  DriverProfileProvider,
} from '@/components/driver-profile-context';

export default function AuthGate({ children }: { children: ReactNode }) {
  const recordingAccount = useRef<string | null | undefined>(undefined);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [selectedFor, setSelectedFor] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        const nextUserId = session?.user.id ?? null;
        if (recordingAccount.current !== undefined && recordingAccount.current !== nextUserId) {
          void stopActiveRecording().catch(() => {
            if (active)
              setMessage('Recording stopped. Reopen Home to review the saved checkpoint.');
          });
        }
        recordingAccount.current = nextUserId;
        setReadyFor((current) => (current === nextUserId ? current : null));
        setUserId(nextUserId);
      }
    });
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        setUserId(data.session?.user.id ?? null);
      })
      .catch((error) => {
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
      getCurrentDriverProfile()
        .then((driverProfile) => {
          if (!active) return;
          setProfile(driverProfile);
          setReadyFor(userId);
        })
        .catch((error) => {
          if (active) setMessage(error.message);
        });
    }
    return () => {
      active = false;
    };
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
      setSelectedFor(null);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  if (userId === undefined) {
    return <ActivityIndicator style={styles.loading} color={Palette.teal} />;
  }

  if (userId && readyFor === userId && profile) {
    if (selectedFor !== userId) {
      return (
        <ProfileSelection
          profile={profile}
          onContinue={() => setSelectedFor(userId)}
          onSignOut={logout}
        />
      );
    }
    return (
      <View key={userId} style={styles.signedIn}>
        <AnalysisReportSync />
        <DriverProfileActionsProvider
          value={async (next) => {
            await selectDriverProfile(next);
            setProfile(next);
          }}
        >
          <DriverProfileProvider value={profile}>{children}</DriverProfileProvider>
        </DriverProfileActionsProvider>
      </View>
    );
  }

  const canSubmit = !busy && !!email.trim() && !!password;

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>
        RoadMetrics
      </Text>
      <Text style={styles.subtitle}>Smart driving tracker</Text>

      {userId ? (
        <View style={styles.form}>
          {message ? (
            <Text style={styles.error}>{message}</Text>
          ) : (
            <Text style={styles.note}>Preparing your driver profile...</Text>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => setAttempt((n) => n + 1)}
            style={styles.primary}
          >
            <Text style={styles.primaryText}>Retry</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={logout} style={styles.secondary}>
            <Text style={styles.secondaryText}>Sign out</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.form}>
          <TextInput
            placeholder="Email"
            placeholderTextColor={Palette.textSecondary}
            accessibilityLabel="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            style={styles.input}
          />
          <TextInput
            placeholder="Password"
            placeholderTextColor={Palette.textSecondary}
            accessibilityLabel="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            style={styles.input}
          />
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => authenticate(false)}
            style={[styles.primary, !canSubmit && styles.disabled]}
          >
            <Text style={styles.primaryText}>{busy ? 'Please wait...' : 'Sign in'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => authenticate(true)}
            style={[styles.secondary, !canSubmit && styles.disabled]}
          >
            <Text style={styles.secondaryText}>Create account</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

function ProfileSelection({
  profile,
  onContinue,
  onSignOut,
}: {
  profile: DriverProfile;
  onContinue: () => void;
  onSignOut: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>
        Choose a driver
      </Text>
      <Text style={styles.subtitle}>Trips you record are saved to this profile.</Text>
      <View style={styles.profileCard}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{profile.display_name.charAt(0).toUpperCase()}</Text>
        </View>
        <Text style={styles.profileName}>{profile.display_name}</Text>
        <Text style={styles.selected}>Selected</Text>
      </View>
      <View style={styles.form}>
        <Pressable accessibilityRole="button" onPress={onContinue} style={styles.primary}>
          <Text style={styles.primaryText}>Continue</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onSignOut} style={styles.secondary}>
          <Text style={styles.secondaryText}>Sign out</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: Palette.background },
  signedIn: { flex: 1, backgroundColor: Palette.background },
  screen: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 8,
    backgroundColor: Palette.background,
  },
  title: { fontSize: 32, fontWeight: '700', color: Palette.text, textAlign: 'center' },
  subtitle: { fontSize: 16, color: Palette.textSecondary, textAlign: 'center', marginBottom: 24 },
  form: { gap: 12 },
  input: {
    minHeight: MinTouchTarget,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.control,
    backgroundColor: Palette.surface,
    paddingHorizontal: 14,
    fontSize: 16,
    color: Palette.text,
  },
  note: { fontSize: 14, color: Palette.textSecondary, textAlign: 'center' },
  error: {
    fontSize: 14,
    textAlign: 'center',
    color: Palette.danger,
    backgroundColor: Palette.dangerSoft,
    borderRadius: Radius.control,
    padding: 12,
  },
  primary: {
    minHeight: MinTouchTarget,
    borderRadius: Radius.control,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: Palette.navyText, fontSize: 16, fontWeight: '600' },
  secondary: {
    minHeight: MinTouchTarget,
    borderRadius: Radius.control,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: Palette.text, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    marginBottom: 16,
    borderRadius: Radius.card,
    borderWidth: 2,
    borderColor: Palette.teal,
    backgroundColor: Palette.tealSoft,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: Palette.navyText, fontSize: 18, fontWeight: '700' },
  profileName: { flex: 1, fontSize: 18, fontWeight: '600', color: Palette.text },
  selected: { fontSize: 13, fontWeight: '600', color: Palette.teal },
});
