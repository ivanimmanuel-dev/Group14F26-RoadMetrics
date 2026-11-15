import { formatMonthYear, parseTimestamp } from '@/lib/trip-format';
import { calculateTripStatistics } from '@/lib/trip-statistics';
import type { Trip, TripSource, TripStatus } from '@/types/trip';

export interface TripHistoryRow {
  id: string;
  title: string;
  startedAt: string | null;
  durationSeconds: number | null;
  source: TripSource;
  status: TripStatus;
  isExample?: boolean;
  // Saved trips have no analysis yet, so this stays null.
  score: number | null;
}

export type TripHistoryFilter = 'all' | TripSource;

export interface TripHistoryGroup {
  heading: string;
  rows: TripHistoryRow[];
}

export function tripTitle(startedAt: string | null): string {
  const date = parseTimestamp(startedAt);
  if (!date) return 'Trip';
  const hour = date.getHours();
  if (hour < 12) return 'Morning drive';
  if (hour < 18) return 'Afternoon drive';
  return 'Evening drive';
}

function startTime(row: TripHistoryRow): number {
  return parseTimestamp(row.startedAt)?.getTime() ?? -Infinity;
}

// Newest first. A trip id appears once even if it is passed in twice.
export function buildTripHistory(trips: readonly Trip[]): TripHistoryRow[] {
  const byId = new Map(trips.map(trip => [trip.id, trip]));
  const rows = [...byId.values()].map((trip): TripHistoryRow => ({
    id: trip.id,
    title: trip.isExample ? 'Example trip' : tripTitle(trip.startedAt),
    startedAt: trip.startedAt,
    durationSeconds: calculateTripStatistics(trip).durationSeconds,
    source: trip.source,
    status: trip.status,
    isExample: trip.isExample === true,
    score: null,
  }));
  return rows.sort((a, b) => startTime(b) - startTime(a));
}

export function filterTripHistory(rows: readonly TripHistoryRow[], filter: TripHistoryFilter): TripHistoryRow[] {
  return filter === 'all' ? [...rows] : rows.filter(row => row.source === filter);
}

export function groupByMonth(rows: readonly TripHistoryRow[]): TripHistoryGroup[] {
  const groups: TripHistoryGroup[] = [];
  for (const row of rows) {
    const heading = row.startedAt === null ? 'Date unavailable' : formatMonthYear(row.startedAt);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.rows.push(row);
    else groups.push({ heading, rows: [row] });
  }
  return groups;
}

export async function loadTripHistory(
  listTrips: (driverProfileId: string) => Promise<readonly Trip[]>,
  driverProfileId: string,
): Promise<TripHistoryRow[]> {
  return buildTripHistory(await listTrips(driverProfileId));
}

export function collectionNotices(trip: Trip): string[] {
  const notices: string[] = [];
  if (trip.status === 'interrupted') notices.push('Recording was interrupted, so part of this trip may be missing.');
  if (trip.samples.length === 0) {
    notices.push('This trip has no readings.');
  } else if (trip.samples.every(s => s.latitude === null || s.longitude === null)) {
    notices.push('No location readings were recorded, so the route is unavailable.');
  } else if (trip.samples.some(s => s.latitude === null || s.longitude === null || s.speed === null)) {
    notices.push('Some readings are missing.');
  }
  return notices;
}
