import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

export type DriverProfile = { id: string; account_id: string; display_name: string };
export let cachedDriverProfile: DriverProfile | null = null;
const loads = new Map<string, Promise<DriverProfile>>();

async function loadProfile(owner: string): Promise<DriverProfile> {
  const cacheKey = `roadmetrics:driver-profile:v1:${owner}`;
  async function remember(profile: DriverProfile) {
    await AsyncStorage.setItem(cacheKey, JSON.stringify(profile));
    cachedDriverProfile = profile;
    return profile;
  }
  try {
    const { error: accountError } = await supabase.from('accounts')
      .upsert({ id: owner }, { onConflict: 'id', ignoreDuplicates: true });
    if (accountError) throw accountError;
    const { data: profiles, error: profileError } = await supabase
      .from('driver_profiles').select('id, account_id, display_name')
      .eq('account_id', owner).order('created_at', { ascending: true }).limit(1);
    if (profileError) throw profileError;
    if (profiles?.length) return remember(profiles[0] as DriverProfile);
    const { data, error } = await supabase.from('driver_profiles')
      .insert({ account_id: owner, display_name: 'My driver profile' })
      .select('id, account_id, display_name').single();
    if (error) throw error;
    return remember(data as DriverProfile);
  } catch (error) {
    // A valid cached session can reopen its own drafts during a network failure.
    // Permission, validation, and missing-profile errors must still be shown.
    const message = error && typeof error === 'object' && 'message' in error
      ? String(error.message) : String(error);
    if (/fetch|network|offline|timed out/i.test(message)) {
      const raw = await AsyncStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as DriverProfile;
        if (cached.account_id === owner && typeof cached.id === 'string') {
          cachedDriverProfile = cached;
          return cached;
        }
      }
    }
    throw error;
  }
}

export async function getCurrentDriverProfile(): Promise<DriverProfile> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Please sign in first.');
  const owner = data.session.user.id;
  if (cachedDriverProfile?.account_id === owner) return cachedDriverProfile;
  let pending = loads.get(owner);
  if (!pending) {
    pending = loadProfile(owner).finally(() => { loads.delete(owner); });
    loads.set(owner, pending);
  }
  return pending;
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return getCurrentDriverProfile();
}
export async function signUp(email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session) return { needsEmailConfirmation: true };
  await getCurrentDriverProfile();
  return { needsEmailConfirmation: false };
}
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  cachedDriverProfile = null;
}
