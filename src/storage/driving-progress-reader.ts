import type { SupabaseClient } from '@supabase/supabase-js';
import type { TripAnalysis, DrivingEventKind } from '../types/driving-analysis';
import {
  calculateDrivingProgress,
  progressPeriods,
  type ProgressDates,
  type ProgressEntry,
  type ProgressTrip,
} from '../lib/driving-progress.ts';
import { cachedRead, readCacheRevision } from '../lib/read-cache.ts';

type TripRow = {
  id: string;
  driver_profile_id: string;
  started_at: string | null;
  ended_at: string | null;
  source: ProgressTrip['source'];
  status: ProgressTrip['status'];
  is_example: boolean;
};
type AnalysisRow = {
  id: string;
  trip_id: string;
  rule_snapshot: TripAnalysis['policy'];
  duration_seconds: number | null;
  route_coverage: number | null;
  speed_coverage: number | null;
  status: TripAnalysis['status'];
  score: number | null;
  deductions: Extract<TripAnalysis, { status: 'complete' }>['deductions'];
  insufficient_reason: Extract<TripAnalysis, { status: 'insufficient-data' }>['reason'];
};

export function createDrivingProgressReader(client: SupabaseClient) {
  async function ownerId() {
    const { data, error } = await client.auth.getSession();
    if (error) throw new Error(error.message);
    const id = data.session?.user.id;
    if (!id) throw new Error('Please sign in first.');
    return id;
  }

  async function snapshot(
    owner: string,
    profile: string,
    dates: ProgressDates,
  ): Promise<ProgressEntry[]> {
    const { data: owned, error: ownerError } = await client
      .from('driver_profiles')
      .select('id')
      .eq('account_id', owner)
      .eq('id', profile)
      .maybeSingle();
    if (ownerError) throw new Error(ownerError.message);
    if (!owned) throw new Error('Choose a driver profile owned by your account.');

    const entries: ProgressEntry[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await client
        .from('trips')
        .select('id, driver_profile_id, started_at, ended_at, source, status, is_example')
        .eq('driver_profile_id', profile)
        .eq('status', 'saved')
        .order('id')
        .range(offset, offset + 99);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as TripRow[];
      entries.push(
        ...rows.map((row) => ({
          trip: {
            id: row.id,
            driverProfileId: row.driver_profile_id,
            startedAt: row.started_at,
            endedAt: row.ended_at,
            source: row.source,
            status: row.status,
            isExample: row.is_example,
          },
          analysis: null,
        })),
      );
      if (rows.length < 100) break;
    }

    const periods = progressPeriods(dates);
    // A one-day buffer covers timezone offsets. Final grouping uses the requested timezone.
    const first = Date.parse(periods.previous.startDate + 'T00:00:00Z') - 86_400_000;
    const last = Date.parse(periods.selected.endDate + 'T00:00:00Z') + 2 * 86_400_000;
    const relevant = entries.filter(({ trip }) => {
      const started = Date.parse(trip.startedAt ?? '');
      return !trip.isExample && started >= first && started < last;
    });
    for (let offset = 0; offset < relevant.length; offset += 100) {
      const batch = relevant.slice(offset, offset + 100);
      const { data, error } = await client
        .from('trip_analysis')
        .select(
          'id, trip_id, rule_snapshot, duration_seconds, route_coverage, speed_coverage, status, score, deductions, insufficient_reason',
        )
        .in(
          'trip_id',
          batch.map((entry) => entry.trip.id),
        );
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as AnalysisRow[];
      const events = new Map<string, { kind: DrivingEventKind }[]>();
      if (rows.length) {
        for (let eventOffset = 0; ; eventOffset += 1000) {
          const { data: eventData, error: eventError } = await client
            .from('driving_events')
            .select('id, analysis_id, kind')
            .in(
              'analysis_id',
              rows.map((row) => row.id),
            )
            .order('id')
            .range(eventOffset, eventOffset + 999);
          if (eventError) throw new Error(eventError.message);
          const eventRows = (eventData ?? []) as { analysis_id: string; kind: DrivingEventKind }[];
          for (const event of eventRows) {
            const list = events.get(event.analysis_id) ?? [];
            list.push({ kind: event.kind });
            events.set(event.analysis_id, list);
          }
          if (eventRows.length < 1000) break;
        }
      }
      const byTrip = new Map(rows.map((row) => [row.trip_id, row]));
      for (const entry of batch) {
        const row = byTrip.get(entry.trip.id);
        if (!row) continue;
        const common = {
          tripId: entry.trip.id,
          driverProfileId: entry.trip.driverProfileId,
          policy: row.rule_snapshot,
          durationSeconds: row.duration_seconds,
          routeCoverage: row.route_coverage,
          speedCoverage: row.speed_coverage,
          events: events.get(row.id) ?? [],
        };
        entry.analysis =
          row.status === 'complete'
            ? { ...common, status: 'complete', score: row.score!, deductions: row.deductions }
            : {
                ...common,
                status: 'insufficient-data',
                score: null,
                reason: row.insufficient_reason,
              };
      }
    }
    if (entries.some((entry) => entry.trip.driverProfileId !== profile))
      throw new Error('Progress data does not match the selected driver.');
    return entries;
  }

  return async (profile: string, dates: ProgressDates) => {
    progressPeriods(dates);
    const owner = await ownerId();
    const recentEnd = new Intl.DateTimeFormat('en-CA', {
      timeZone: dates.timeZone ?? 'America/Toronto',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const part = (type: string) => recentEnd.find((value) => value.type === type)!.value;
    const endDate = `${part('year')}-${part('month')}-${part('day')}`;
    const startDate = new Date(Date.parse(endDate + 'T00:00:00Z') - 29 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const warmDates = { startDate, endDate, timeZone: dates.timeZone };
    const warmStart = progressPeriods(warmDates).previous.startDate;
    const requested = progressPeriods(dates);
    const window =
      requested.previous.startDate >= warmStart && dates.endDate <= endDate ? warmDates : dates;
    const key = JSON.stringify(['progress', owner, profile, window]);
    for (let attempt = 0; attempt < 2; attempt++) {
      const generation = readCacheRevision();
      const entries = await cachedRead(key, () => snapshot(owner, profile, window));
      if ((await ownerId()) !== owner)
        throw new Error('The signed-in account changed while loading.');
      if (generation === readCacheRevision())
        return calculateDrivingProgress(entries, profile, dates);
    }
    throw new Error('Progress changed while loading. Refresh progress.');
  };
}
