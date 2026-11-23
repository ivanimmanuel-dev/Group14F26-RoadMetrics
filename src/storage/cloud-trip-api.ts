import { invalidateReadCache } from '@/lib/read-cache';
import { ownedRead } from './owned-read';
import { DeletedTripError } from '@/lib/pending-trip-store';
import { supabase } from '@/lib/supabase';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import type { Trip, TripSample } from '@/types/trip';
import type { TripHistoryEntry } from '@/lib/trip-history';

type TripRow = {
  id: string;
  driver_profile_id: string;
  started_at: string | null;
  ended_at: string | null;
  source: Trip['source'];
  status: Trip['status'];
  is_example: boolean;
  interruptions: Trip['interruptions'];
};

type HistoryRow = Pick<
  TripRow,
  'id' | 'started_at' | 'ended_at' | 'source' | 'status' | 'is_example'
> & {
  trip_analysis: TripHistoryEntry['analysis'];
};

type ReadingRow = {
  sequence: number;
  observed_at: string;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  speed_unit: TripSample['speedUnit'];
  source: TripSample['source'];
  quality_flags: string[];
};

async function readTrip(row: TripRow): Promise<Trip> {
  const samples: TripSample[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('readings')
      .select('*')
      .eq('trip_id', row.id)
      .order('sequence')
      .range(offset, offset + 999);
    if (error) throw error;
    const readings = (data ?? []) as ReadingRow[];
    samples.push(
      ...readings.map((reading) => ({
        sequence: reading.sequence,
        observedAt: reading.observed_at,
        latitude: reading.latitude,
        longitude: reading.longitude,
        speed: reading.speed,
        speedUnit: reading.speed_unit,
        source: reading.source,
        qualityFlags: reading.quality_flags,
      })),
    );
    if (readings.length < 1000) break;
  }
  return {
    id: row.id,
    driverProfileId: row.driver_profile_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    source: row.source,
    status: row.status,
    isExample: row.is_example ?? false,
    interruptions: row.interruptions ?? [],
    samples,
  };
}

const remoteTrips = {
  async deleteTrip(driverProfileId: string, tripId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_trip', {
      profile_id: driverProfileId,
      trip_id: tripId,
    });
    if (error) throw new Error(error.message);
    invalidateReadCache();
  },
  async saveTrip(trip: Trip): Promise<void> {
    const { error } = await supabase.rpc('save_trip', { payload: trip });
    if (
      error?.code === 'PT410' &&
      error.message === 'This trip was deleted and cannot be saved again.'
    ) {
      throw new DeletedTripError();
    }
    if (error) throw error;
    invalidateReadCache();
  },

  async listTripSummaries(driverProfileId: string, limit = Infinity): Promise<TripHistoryEntry[]> {
    const trips: TripHistoryEntry[] = [];
    for (let offset = 0; offset < limit; offset += 100) {
      const { data, error } = await supabase
        .from('trips')
        .select(
          'id, started_at, ended_at, source, status, is_example, trip_analysis(status, score)',
        )
        .eq('driver_profile_id', driverProfileId)
        .order('started_at', { ascending: false, nullsFirst: false })
        .order('id')
        .range(offset, Math.min(offset + 99, limit - 1))
        .overrideTypes<HistoryRow[], { merge: false }>();
      if (error) throw error;
      const rows = data ?? [];
      trips.push(
        ...rows.map((row) => ({
          id: row.id,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          source: row.source,
          status: row.status,
          isExample: row.is_example,
          analysis: row.trip_analysis,
        })),
      );
      if (rows.length < 100) break;
    }
    return trips;
  },

  async getTrip(driverProfileId: string, tripId: string): Promise<Trip> {
    const { data, error } = await supabase
      .from('trips')
      .select('*')
      .eq('driver_profile_id', driverProfileId)
      .eq('id', tripId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new SavedTripNotFoundError();
    return readTrip(data as TripRow);
  },
};

export const cloudTrips = {
  ...remoteTrips,
  listTripSummaries(profile: string, limit = Infinity) {
    return ownedRead(['history', profile, String(limit)], () =>
      remoteTrips.listTripSummaries(profile, limit),
    );
  },
  getTrip(profile: string, trip: string) {
    return ownedRead(['trip', profile, trip], () => remoteTrips.getTrip(profile, trip));
  },
};
