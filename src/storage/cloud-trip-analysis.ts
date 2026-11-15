import { supabase } from '@/lib/supabase';
import type { TripAnalysis } from '@/types/driving-analysis';

export const cloudTripAnalysis = {
  async replaceAnalysis(analysis: TripAnalysis): Promise<void> {
    const { error } = await supabase.rpc('replace_trip_analysis', { payload: analysis });
    if (error) throw new Error(error.message);
  },

  async getAnalysis(driverProfileId: string, tripId: string): Promise<TripAnalysis | null> {
    const { data, error } = await supabase.rpc('get_trip_analysis', {
      profile_id: driverProfileId,
      trip_id: tripId,
    });
    if (error) throw new Error(error.message);
    return data as TripAnalysis | null;
  },
};
