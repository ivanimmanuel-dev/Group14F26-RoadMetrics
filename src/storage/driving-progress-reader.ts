import type { SupabaseClient } from '@supabase/supabase-js';
import type { TripAnalysis } from '../types/driving-analysis';
import { loadDrivingProgress, type ProgressDates, type ProgressTrip } from '../lib/driving-progress.ts';

export function createDrivingProgressReader(client: SupabaseClient) {
  return async (driverProfileId: string, dates: ProgressDates) => loadDrivingProgress({
    async currentOwner() {
      const { data, error } = await client.auth.getSession();
      if (error) throw new Error(error.message);
      return data.session?.user.id ?? '';
    },
    async ownsProfile(owner, id) {
      const { data, error } = await client.from('driver_profiles').select('id')
        .eq('account_id', owner).eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      return data?.id === id;
    },
    async listTrips(id) {
      const trips: ProgressTrip[] = [];
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await client.from('trips')
          .select('id, driver_profile_id, started_at, ended_at, source, status, is_example')
          .eq('driver_profile_id', id).eq('status', 'saved').order('id').range(offset, offset + 99);
        if (error) throw new Error(error.message);
        const rows = data ?? [];
        trips.push(...rows.map(row => ({ id: row.id, driverProfileId: row.driver_profile_id,
          startedAt: row.started_at, endedAt: row.ended_at, source: row.source, status: row.status, isExample: row.is_example })));
        if (rows.length < 100) return trips;
      }
    },
    async getAnalysis(profile, trip) {
      const { data, error } = await client.rpc('get_trip_analysis', { profile_id: profile, trip_id: trip });
      if (error) throw new Error(error.message);
      return data as TripAnalysis | null;
    },
  }, driverProfileId, dates);
}
