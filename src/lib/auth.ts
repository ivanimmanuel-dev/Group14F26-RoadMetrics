import { stopActiveRecording } from './recording-lifecycle';
import { invalidateReadCache } from './read-cache';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { isProfileRecording } from './trip-recorder';

export type DriverProfile = { id: string; account_id: string; display_name: string };
export let cachedDriverProfile: DriverProfile | null = null;
const loads = new Map<string, Promise<DriverProfile>>();
let selecting = false;

async function loadProfile(owner: string): Promise<DriverProfile> {
  const cacheKey = `roadmetrics:driver-profile:v1:${owner}`;
  async function remember(profile: DriverProfile) {
    await AsyncStorage.setItem(cacheKey, JSON.stringify(profile));
    cachedDriverProfile = profile;
    return profile;
  }
  try {
    const { error: accountError } = await supabase
      .from('accounts')
      .upsert({ id: owner }, { onConflict: 'id', ignoreDuplicates: true });
    if (accountError) throw accountError;
    const remembered = await AsyncStorage.getItem(cacheKey);
    const rememberedId = remembered ? (JSON.parse(remembered) as DriverProfile).id : null;
    if (rememberedId) {
      const { data, error } = await supabase
        .from('driver_profiles')
        .select('id, account_id, display_name')
        .eq('account_id', owner)
        .eq('id', rememberedId)
        .maybeSingle();
      if (error) throw error;
      if (data) return remember(data as DriverProfile);
    }
    const { data: profiles, error: profileError } = await supabase
      .from('driver_profiles')
      .select('id, account_id, display_name')
      .eq('account_id', owner)
      .order('created_at', { ascending: true })
      .limit(1);
    if (profileError) throw profileError;
    if (profiles?.length) return remember(profiles[0] as DriverProfile);
    const { data, error } = await supabase
      .from('driver_profiles')
      .insert({ account_id: owner, display_name: 'My driver profile' })
      .select('id, account_id, display_name')
      .single();
    if (error) throw error;
    return remember(data as DriverProfile);
  } catch (error) {
    // A valid cached session can reopen its own drafts during a network failure.
    // Permission, validation, and missing-profile errors must still be shown.
    const message =
      error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : String(error);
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
  if (selecting) throw new Error('Please wait for the driver selection to finish.');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error('Please sign in first.');
  const owner = data.session.user.id;
  if (cachedDriverProfile?.account_id === owner) return cachedDriverProfile;
  let pending = loads.get(owner);
  if (!pending) {
    pending = loadProfile(owner).finally(() => {
      loads.delete(owner);
    });
    loads.set(owner, pending);
  }
  return pending;
}

export async function selectDriverProfile(profile: DriverProfile): Promise<void> {
  const current = await getCurrentDriverProfile();
  if (profile.account_id !== current.account_id)
    throw new Error('This profile belongs to another account.');
  const switching = profile.id !== current.id;
  const raw = switching
    ? await AsyncStorage.getItem(`roadmetrics:active:v1:${current.account_id}:${current.id}`)
    : null;
  const checkpoint = raw ? JSON.parse(raw) : null;
  const blocked = () =>
    switching &&
    (isProfileRecording(current.account_id, current.id) ||
      (checkpoint &&
        (checkpoint.endedAt === null || ['saving', 'save-failed'].includes(checkpoint.status))));
  if (blocked()) throw new Error('End and save the current trip before switching drivers.');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session?.user.id !== current.account_id)
    throw new Error('The signed-in account changed.');
  // Reserve selection after the last lock check; new recorder requests must wait.
  if (blocked()) throw new Error('End and save the current trip before switching drivers.');
  if (selecting) throw new Error('Please wait for the driver selection to finish.');
  selecting = true;
  try {
    await AsyncStorage.setItem(
      `roadmetrics:driver-profile:v1:${profile.account_id}`,
      JSON.stringify(profile),
    );
    const session = await supabase.auth.getSession();
    if (session.error) throw session.error;
    if (session.data.session?.user.id !== profile.account_id)
      throw new Error('The signed-in account changed.');
    invalidateReadCache();
    cachedDriverProfile = profile;
  } finally {
    selecting = false;
  }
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
  await stopActiveRecording();
  invalidateReadCache();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  cachedDriverProfile = null;
}
