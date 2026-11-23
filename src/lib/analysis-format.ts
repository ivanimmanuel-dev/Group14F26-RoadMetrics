import type { DrivingEventKind, TripAnalysis } from '../types/driving-analysis';

export const EVENT_LABELS: Record<DrivingEventKind, string> = {
  acceleration: 'Rapid acceleration',
  braking: 'Hard braking',
  'speed-threshold': 'Speed threshold',
};

export function eventCountLabel(count: number): string {
  return count === 1 ? '1 event' : `${count} events`;
}

export function formatDeduction(points: number): string {
  return points === 0 ? '0' : `-${points}`;
}

type Insufficient = Extract<TripAnalysis, { status: 'insufficient-data' }>;

export function insufficientDataMessage(analysis: Insufficient): string {
  switch (analysis.reason) {
    case 'invalid-duration':
      return 'This trip is missing a valid start or end time.';
    case 'short-trip':
      return `This trip was too short to score.\nTrips need at least ${analysis.policy.minimumDurationSeconds} seconds.`;
    case 'low-speed-coverage':
      return 'There were not enough usable speed readings to score this trip.';
  }
}
