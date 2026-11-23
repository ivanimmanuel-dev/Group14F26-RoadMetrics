import type {
  AnalysisPolicy,
  DrivingEvent,
  DrivingEventInterval,
  DrivingEventKind,
  TripAnalysis,
} from '../types/driving-analysis';
import type { Trip, TripSample } from '../types/trip';
import { validateTripQuality } from './trip-quality.ts';
import { timestampMilliseconds } from './trip-statistics.ts';

export const PROTOTYPE_ANALYSIS_POLICY = {
  version: 'prototype-v1',
  accelerationThresholdMps2: 3,
  brakingThresholdMps2: -3,
  speedThresholdKmh: 80,
  minimumEventIntervals: 2,
  maximumScore: 100,
  minimumDurationSeconds: 60,
  minimumSpeedCoverage: 0.7,
  pointsPerEvent: { acceleration: 5, braking: 7, 'speed-threshold': 4 },
} as const satisfies AnalysisPolicy;

// Speed conversion can put an exact cutoff slightly on the wrong side.
const accelerationToleranceMps2 = 1e-9;

const eventKinds: readonly DrivingEventKind[] = ['acceleration', 'braking', 'speed-threshold'];
type TripQuality = ReturnType<typeof validateTripQuality>;

function speedMps(sample: TripSample) {
  const speed = sample.speed!;
  return sample.speedUnit === 'km/h' ? speed / 3.6 : speed;
}

export function detectDrivingEvents(
  quality: TripQuality,
  policy: AnalysisPolicy = PROTOTYPE_ANALYSIS_POLICY,
): DrivingEvent[] {
  const events: DrivingEvent[] = [];
  const episodes = new Map<DrivingEventKind, DrivingEventInterval[]>();
  const thresholds = {
    acceleration: policy.accelerationThresholdMps2,
    braking: policy.brakingThresholdMps2,
    'speed-threshold': policy.speedThresholdKmh,
  };

  function finish(kind: DrivingEventKind) {
    const intervals = episodes.get(kind);
    episodes.delete(kind);
    if (!intervals || intervals.length < policy.minimumEventIntervals) return;

    const peakValue = intervals.reduce(
      (peak, interval) =>
        kind === 'braking' ? Math.min(peak, interval.value) : Math.max(peak, interval.value),
      intervals[0].value,
    );
    events.push({
      kind,
      intervals,
      peakValue,
      threshold: thresholds[kind],
      ruleVersion: policy.version,
      startedAt: intervals[0].startedAt,
      endedAt: intervals[intervals.length - 1].endedAt,
      unit: kind === 'speed-threshold' ? 'km/h' : 'm/s²',
    });
  }

  quality.intervals.forEach((interval, index) => {
    if (!interval.accelerationEligible || interval.seconds === null) {
      eventKinds.forEach(finish);
      return;
    }

    const from = quality.samples[index];
    const to = quality.samples[index + 1];
    const startSpeedMps = speedMps(from);
    const endSpeedMps = speedMps(to);
    const acceleration = (endSpeedMps - startSpeedMps) / interval.seconds;
    const peakSpeedKmh = Math.max(startSpeedMps, endSpeedMps) * 3.6;
    const exceedsSpeedThreshold =
      Math.min(startSpeedMps, endSpeedMps) > policy.speedThresholdKmh / 3.6;
    const qualifies = {
      acceleration:
        Number.isFinite(acceleration) &&
        acceleration >= thresholds.acceleration - accelerationToleranceMps2,
      braking:
        Number.isFinite(acceleration) &&
        acceleration <= thresholds.braking + accelerationToleranceMps2,
      'speed-threshold': Number.isFinite(peakSpeedKmh) && exceedsSpeedThreshold,
    };
    for (const kind of eventKinds) {
      if (!qualifies[kind]) {
        finish(kind);
        continue;
      }
      const evidence = {
        fromSequence: from.sequence,
        toSequence: to.sequence,
        startedAt: from.observedAt,
        endedAt: to.observedAt,
        startSpeedMps,
        endSpeedMps,
        value: kind === 'speed-threshold' ? peakSpeedKmh : acceleration,
      };
      const episode = episodes.get(kind);
      if (episode) episode.push(evidence);
      else episodes.set(kind, [evidence]);
    }
  });
  eventKinds.forEach(finish);

  return events.sort(
    (a, b) =>
      a.intervals[0].fromSequence - b.intervals[0].fromSequence ||
      eventKinds.indexOf(a.kind) - eventKinds.indexOf(b.kind),
  );
}

export function analyzeTrip(
  trip: Trip,
  policy: AnalysisPolicy = PROTOTYPE_ANALYSIS_POLICY,
): TripAnalysis {
  const quality = validateTripQuality(trip);
  const start = timestampMilliseconds(trip.startedAt);
  const end = timestampMilliseconds(trip.endedAt);
  const durationSeconds =
    start !== null && end !== null && end > start ? (end - start) / 1000 : null;
  const events = detectDrivingEvents(quality, policy);
  const result = {
    tripId: trip.id,
    driverProfileId: trip.driverProfileId,
    policy,
    durationSeconds,
    routeCoverage: quality.coverage,
    speedCoverage: quality.speedCoverage,
    events,
  };
  if (durationSeconds === null)
    return { ...result, status: 'insufficient-data', score: null, reason: 'invalid-duration' };
  if (durationSeconds < policy.minimumDurationSeconds) {
    return { ...result, status: 'insufficient-data', score: null, reason: 'short-trip' };
  }
  if (quality.speedCoverage === null || quality.speedCoverage < policy.minimumSpeedCoverage) {
    return { ...result, status: 'insufficient-data', score: null, reason: 'low-speed-coverage' };
  }

  let score = policy.maximumScore;
  const deductions = eventKinds.map((kind) => {
    const eventCount = events.filter((event) => event.kind === kind).length;
    const pointsPerEvent = policy.pointsPerEvent[kind];
    const deductedPoints = Math.min(score, eventCount * pointsPerEvent);
    score -= deductedPoints;
    return { kind, eventCount, pointsPerEvent, deductedPoints };
  });
  return { ...result, status: 'complete', score, deductions };
}
