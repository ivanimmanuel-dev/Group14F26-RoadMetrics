import type { DrivingEventKind, ScoreDeduction, TripAnalysis } from '../types/driving-analysis';

export const EVENT_LABELS: Record<DrivingEventKind, string> = {
  acceleration: 'Rapid acceleration',
  braking: 'Hard braking',
  'speed-threshold': 'Speed threshold',
};

export function eventCountLabel(count: number): string {
  return count === 1 ? '1 event' : `${count} events`;
}

export function formatCoverage(coverage: number | null): string {
  // Rounded down, so a value just under the scoring minimum is never shown as meeting it.
  return coverage === null ? 'Coverage unavailable' : `${Math.floor(coverage * 100 + 1e-9)}% coverage`;
}

export function totalDeducted(deductions: readonly ScoreDeduction[]): number {
  return deductions.reduce((total, deduction) => total + deduction.deductedPoints, 0);
}

export function formatDeduction(points: number): string {
  return points === 0 ? '0' : `-${points}`;
}

type Insufficient = Extract<TripAnalysis, { status: 'insufficient-data' }>;

export function insufficientDataMessage(analysis: Insufficient): string {
  switch (analysis.reason) {
    case 'invalid-duration':
      return 'This trip has no valid start and end time, so its length cannot be measured.';
    case 'short-trip':
      return `This trip is shorter than ${analysis.policy.minimumDurationSeconds} seconds, which is the minimum needed for a score.`;
    case 'low-speed-coverage':
      return `Fewer than ${Math.round(analysis.policy.minimumSpeedCoverage * 100)}% of this trip has usable speed readings, so a score cannot be given.`;
  }
}
