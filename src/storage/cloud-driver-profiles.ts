import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentDriverProfile } from '@/lib/auth';
import { invalidateReadCache } from '@/lib/read-cache';
import { listPendingTrips } from './cloud-trips';
import { isProfileRecording } from '@/lib/trip-recorder';
import { supabase } from '@/lib/supabase';
import { createDriverProfileService } from '@/lib/driver-profiles';
import type { DriverProfile } from '@/lib/auth';

const columns = 'id, account_id, display_name';

const profiles = createDriverProfileService(
  {
    async list(owner) {
      const profiles: DriverProfile[] = [];
      // A second ordering key makes pagination stable for equal creation times.
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await supabase
          .from('driver_profiles')
          .select(columns)
          .eq('account_id', owner)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + 99);
        if (error) throw new Error(error.message);
        const page = (data ?? []) as DriverProfile[];
        profiles.push(...page);
        if (page.length < 100) return profiles;
      }
    },
    async create(owner, displayName) {
      // Create the account row for the signed-in user.
      const { error: accountError } = await supabase
        .from('accounts')
        .upsert({ id: owner }, { onConflict: 'id', ignoreDuplicates: true });
      if (accountError) throw new Error(accountError.message);
      const { data, error } = await supabase
        .from('driver_profiles')
        .insert({ account_id: owner, display_name: displayName })
        .select(columns)
        .single();
      if (error) throw new Error(error.message);
      return data as DriverProfile;
    },
    async rename(owner, profileId, displayName) {
      // Renaming keeps the profile ID and its trip references.
      const { data, error } = await supabase
        .from('driver_profiles')
        .update({ display_name: displayName })
        .eq('id', profileId)
        .eq('account_id', owner)
        .select(columns)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as DriverProfile | null;
    },
  },
  async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error('Please sign in first.');
    return data.session.user.id;
  },
);

export const cloudDriverProfiles = {
  ...profiles,
  async delete(profileId: string): Promise<void> {
    const current = await getCurrentDriverProfile();
    if (profileId === current.id)
      throw Error('Select another driver before deleting this profile.');
    const owner = current.account_id;
    const checkpoint = await AsyncStorage.getItem(`roadmetrics:active:v1:${owner}:${profileId}`);
    const active = checkpoint ? JSON.parse(checkpoint) : null;
    if (
      isProfileRecording(owner, profileId) ||
      (active && (active.endedAt === null || ['saving', 'save-failed'].includes(active.status))) ||
      (await listPendingTrips()).some((trip) => trip.driverProfileId === profileId)
    ) {
      throw Error("Finish and save this driver's pending trips before deleting their profile.");
    }
    const session = await supabase.auth.getSession();
    if (session.error) throw session.error;
    if (session.data.session?.user.id !== owner) throw Error('The signed-in account changed.');
    const { data, error } = await supabase
      .from('driver_profiles')
      .delete()
      .eq('id', profileId)
      .eq('account_id', owner)
      .select('id')
      .maybeSingle();
    if (error?.code === '23503')
      throw Error("Delete this driver's saved trips before deleting their profile.");
    if (error) throw Error(error.message);
    if (!data) throw Error('This driver profile is no longer available.');
    invalidateReadCache();
  },
};
