import type { Trip, TripSample } from '../types/trip';
import { validateTripQuality } from './trip-quality';

export type RoutePoint = { latitude: number; longitude: number };

export type TripRoute = {
  segments: RoutePoint[][];
  points: RoutePoint[];
  locatedReadings: number;
  hasGaps: boolean;
};

function toPoint(sample: TripSample): RoutePoint {
  return { latitude: sample.latitude as number, longitude: sample.longitude as number };
}

/** Joins consecutive readings into lines. A gap or interruption starts a new line. */
export function buildTripRoute(trip: Trip): TripRoute {
  const { samples, intervals, gaps } = validateTripQuality(trip);
  const segments: RoutePoint[][] = [];
  let current: RoutePoint[] = [];

  function closeSegment() {
    if (current.length > 1) segments.push(current);
    current = [];
  }

  intervals.forEach((interval, index) => {
    if (!interval.routeEligible) {
      closeSegment();
      return;
    }
    if (current.length === 0) current.push(toPoint(samples[index]));
    current.push(toPoint(samples[index + 1]));
  });
  closeSegment();

  const locatedReadings = samples.filter(sample => !sample.qualityFlags.includes('invalid-coordinates')).length;

  return {
    segments,
    points: segments.flat(),
    locatedReadings,
    hasGaps: gaps.some(interval => interval.seconds === null || interval.seconds > 0),
  };
}
