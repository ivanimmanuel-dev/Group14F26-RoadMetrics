import type { Trip, TripStatistics } from '../types/trip';

export type TripStatisticsInput = Pick<Trip, 'startedAt' | 'endedAt' | 'samples'>;

export function timestampMilliseconds(value: string | null): number | null {
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!match) return null;

  const milliseconds = Date.parse(value);
  const calendarDate = Date.parse(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(milliseconds) || !Number.isFinite(calendarDate)) return null;

  // Reject impossible dates that Date.parse would roll into the following month.
  return new Date(calendarDate).toISOString().slice(0, 10) === match[1] ? milliseconds : null;
}

/** Returns unrounded values; unavailable measurements remain null. */
export function calculateTripStatistics(trip: TripStatisticsInput): TripStatistics {
  const start = timestampMilliseconds(trip.startedAt);
  const end = timestampMilliseconds(trip.endedAt);
  const durationSeconds =
    start !== null && end !== null && end >= start ? (end - start) / 1000 : null;

  let maximumSpeedKmh: number | null = null;
  for (const sample of trip.samples) {
    if (typeof sample.speed !== 'number' || !Number.isFinite(sample.speed) || sample.speed < 0) {
      continue;
    }
    let speedKmh = sample.speed;
    if (sample.speedUnit === 'm/s') speedKmh *= 3.6;
    else if (sample.speedUnit !== 'km/h') continue;
    if (!Number.isFinite(speedKmh)) continue;
    if (maximumSpeedKmh === null || speedKmh > maximumSpeedKmh) maximumSpeedKmh = speedKmh;
  }

  return { durationSeconds, maximumSpeedKmh };
}

export async function loadTripWithStatistics(
  getTrip: (driverProfileId: string, tripId: string) => Promise<Trip>,
  driverProfileId: string,
  tripId: string,
): Promise<{ trip: Trip; statistics: TripStatistics }> {
  const trip = await getTrip(driverProfileId, tripId);
  if (trip.id !== tripId || trip.driverProfileId !== driverProfileId) {
    throw new Error('The retrieved trip does not match the selected trip.');
  }

  return { trip, statistics: calculateTripStatistics(trip) };
}
