import { supabase } from '@/lib/supabase';
import { cachedRead, readCacheRevision } from '@/lib/read-cache';

export async function ownedRead<T>(key: readonly unknown[], read: () => Promise<T>): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const owner = data.session?.user.id;
  if (!owner) throw new Error('Please sign in first.');
  // A background save can invalidate a concurrent read. Retry once with fresh data.
  for (let attempt = 0; attempt < 2; attempt++) {
    const revision = readCacheRevision();
    const value = await cachedRead(JSON.stringify([owner, ...key]), read);
    const { data: current, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (current.session?.user.id !== owner) throw new Error('The signed-in account changed.');
    if (revision === readCacheRevision()) return value;
  }
  throw new Error('Trip data changed while loading. Try again.');
}
