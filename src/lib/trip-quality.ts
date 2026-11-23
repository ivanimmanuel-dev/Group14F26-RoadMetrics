import type { Trip, TripSample } from '../types/trip';
import { timestampMilliseconds } from './trip-statistics.ts';

/** Foreground GPS continuity: an interval of at most 10 seconds is continuous. */
export const MAX_CONTINUOUS_SECONDS = 10;
const time = (value: string | null) => timestampMilliseconds(value) ?? NaN;
function coordinate(value: number | null, limit: number) {
  return value !== null && Number.isFinite(value) && Math.abs(value) <= limit;
}
function speed(sample: TripSample) {
  return (
    sample.speed !== null &&
    Number.isFinite(sample.speed) &&
    sample.speed >= 0 &&
    (sample.speedUnit === 'm/s' || sample.speedUnit === 'km/h')
  );
}
function coveredDuration(ranges: [number, number][]) {
  let seconds = 0;
  let coveredUntil = -Infinity;
  for (const [left, right] of ranges.sort((a, b) => a[0] - b[0])) {
    seconds += Math.max(0, right - Math.max(left, coveredUntil)) / 1000;
    coveredUntil = Math.max(coveredUntil, right);
  }
  return seconds;
}

export function validateTripQuality(trip: Trip) {
  const samples = trip.samples.map((sample) => {
    const flags = new Set(sample.qualityFlags);
    if (!coordinate(sample.latitude, 90) || !coordinate(sample.longitude, 180))
      flags.add('invalid-coordinates');
    if (!speed(sample)) flags.add('unavailable-speed');
    if (!Number.isFinite(time(sample.observedAt))) flags.add('invalid-time');
    return { ...sample, qualityFlags: [...flags] };
  });
  const intervals: {
    fromSequence: number;
    toSequence: number;
    seconds: number | null;
    routeEligible: boolean;
    accelerationEligible: boolean;
    reasons: string[];
  }[] = [];
  const coverageRanges: [number, number][] = [];
  const speedRanges: [number, number][] = [];
  const start = time(trip.startedAt),
    end = time(trip.endedAt);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i];
    const from = time(a.observedAt),
      to = time(b.observedAt);
    const seconds = (to - from) / 1000;
    const reasons: string[] = [];
    if (!Number.isFinite(seconds) || seconds <= 0) reasons.push('invalid-interval');
    if ([a, b].some((s) => s.qualityFlags.includes('invalid-time'))) reasons.push('invalid-time');
    if (seconds > MAX_CONTINUOUS_SECONDS) reasons.push('collection-gap');
    if (b.sequence !== a.sequence + 1) reasons.push('sequence-gap');
    if ([a, b].some((s) => s.qualityFlags.includes('invalid-coordinates')))
      reasons.push('invalid-coordinates');
    if (
      trip.interruptions?.some(
        (marker) =>
          time(marker.startedAt) < to && (marker.endedAt === null || time(marker.endedAt) > from),
      )
    )
      reasons.push('interruption');
    const routeEligible = reasons.length === 0;
    const accelerationEligible = routeEligible && speed(a) && speed(b);
    if (!speed(a) || !speed(b)) reasons.push('unavailable-speed');
    if (routeEligible && Number.isFinite(start) && Number.isFinite(end)) {
      const left = Math.max(from, start),
        right = Math.min(to, end);
      if (right > left) {
        coverageRanges.push([left, right]);
        if (accelerationEligible) speedRanges.push([left, right]);
      }
    }
    intervals.push({
      fromSequence: a.sequence,
      toSequence: b.sequence,
      seconds: Number.isFinite(seconds) ? seconds : null,
      routeEligible,
      accelerationEligible,
      reasons,
    });
  }
  const coveredSeconds = coveredDuration(coverageRanges);
  const speedCoveredSeconds = coveredDuration(speedRanges);
  const durationSeconds = (end - start) / 1000;
  const coverage = (seconds: number) =>
    durationSeconds > 0 ? Math.min(1, seconds / durationSeconds) : null;
  return {
    samples,
    intervals,
    gaps: intervals.filter((interval) => !interval.routeEligible),
    coveredSeconds,
    coverage: coverage(coveredSeconds),
    speedCoverage: coverage(speedCoveredSeconds),
  };
}
