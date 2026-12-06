import 'react-native-url-polyfill/auto';
import { fetchWithTimeout } from './network';
import { invalidateReadCache } from '@/lib/read-cache';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error('Missing Supabase settings in .env.local');
}

export const supabase = createClient(url, key, {
  global: { fetch: fetchWithTimeout },
  auth: {
    ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    lock: processLock,
  },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}

let cacheOwner: string | null | undefined;
supabase.auth.onAuthStateChange((event, session) => {
  const owner = session?.user.id ?? null;
  if (owner !== cacheOwner || event === 'SIGNED_OUT') invalidateReadCache();
  cacheOwner = owner;
});
