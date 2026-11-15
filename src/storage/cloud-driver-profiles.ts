import { supabase } from '@/lib/supabase';
import { createDriverProfileService } from '@/lib/driver-profiles';
import type { DriverProfile } from '@/lib/auth';

const columns = 'id, account_id, display_name';

export const cloudDriverProfiles = createDriverProfileService({
  async list(owner) {
    const profiles: DriverProfile[] = [];
    // A second ordering key makes pagination stable for equal creation times.
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await supabase.from('driver_profiles').select(columns)
        .eq('account_id', owner).order('created_at', { ascending: true })
        .order('id', { ascending: true }).range(offset, offset + 99);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as DriverProfile[];
      profiles.push(...page);
      if (page.length < 100) return profiles;
    }
  },
  async create(owner, displayName) {
    // Mirrors sign-in bootstrap for a newly authenticated account. No caller
    // can supply a different owner; database RLS remains authoritative.
    const { error: accountError } = await supabase.from('accounts')
      .upsert({ id: owner }, { onConflict: 'id', ignoreDuplicates: true });
    if (accountError) throw new Error(accountError.message);
    const { data, error } = await supabase.from('driver_profiles')
      .insert({ account_id: owner, display_name: displayName }).select(columns).single();
    if (error) throw new Error(error.message);
    return data as DriverProfile;
  },
  async rename(owner, profileId, displayName) {
    // Only the name is mutable. Preserve identity and existing trip references.
    const { data, error } = await supabase.from('driver_profiles')
      .update({ display_name: displayName }).eq('id', profileId).eq('account_id', owner)
      .select(columns).maybeSingle();
    if (error) throw new Error(error.message);
    return data as DriverProfile | null;
  },
}, async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error('Please sign in first.');
  return data.session.user.id;
});
