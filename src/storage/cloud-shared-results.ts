import { supabase } from '@/lib/supabase';
import type { ViewerScope } from './cloud-viewer-grants';
import type { TripInterruption, TripSample, TripSource } from '@/types/trip';

export const SharedTripPageSize = 50;
export const SharedRoutePageSize = 500;

export type SharedDriver = { id: string; displayName: string; scope: ViewerScope };

export type SharedTrip = {
  id: string;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  source: TripSource;
  isExample: boolean;
  analysisStatus: 'complete' | 'insufficient-data' | 'unavailable';
  score: number | null;
};

export type SharedTripPage = { scope: ViewerScope; trips: SharedTrip[] };

export type SharedRoutePage = {
  tripId: string;
  driverProfileId: string;
  startedAt: string | null;
  endedAt: string | null;
  source: TripSource;
  interruptions: TripInterruption[];
  samples: Pick<
    TripSample,
    'sequence' | 'observedAt' | 'latitude' | 'longitude' | 'qualityFlags'
  >[];
};

export const cloudSharedResults = {
  async listDrivers(): Promise<SharedDriver[]> {
    const { data, error } = await supabase.rpc('list_shared_drivers');
    if (error) throw new Error(error.message);
    return data ?? [];
  },

  async listTrips(profileId: string, offset = 0): Promise<SharedTripPage | null> {
    const { data, error } = await supabase.rpc('list_shared_trips', {
      profile_id: profileId,
      page_offset: offset,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getRoute(
    profileId: string,
    tripId: string,
    afterSequence = -1,
  ): Promise<SharedRoutePage | null> {
    const { data, error } = await supabase.rpc('get_shared_route', {
      profile_id: profileId,
      trip_id: tripId,
      after_sequence: afterSequence,
    });
    if (error) throw new Error(error.message);
    return data;
  },
};
