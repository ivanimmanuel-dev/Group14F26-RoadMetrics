export type DrivingEventKind = 'acceleration' | 'braking' | 'speed-threshold';

export interface AnalysisPolicy {
  readonly version: string;
  readonly accelerationThresholdMps2: number;
  readonly brakingThresholdMps2: number;
  readonly speedThresholdKmh: number;
  readonly minimumEventIntervals: number;
  readonly maximumScore: number;
  readonly minimumDurationSeconds: number;
  readonly minimumSpeedCoverage: number;
  readonly pointsPerEvent: Readonly<Record<DrivingEventKind, number>>;
}

export interface DrivingEventInterval {
  fromSequence: number;
  toSequence: number;
  startedAt: string;
  endedAt: string;
  startSpeedMps: number;
  endSpeedMps: number;
  value: number;
}

export interface DrivingEvent {
  kind: DrivingEventKind;
  startedAt: string;
  endedAt: string;
  ruleVersion: string;
  unit: 'm/s²' | 'km/h';
  threshold: number;
  peakValue: number;
  intervals: DrivingEventInterval[];
}

export interface ScoreDeduction {
  kind: DrivingEventKind;
  eventCount: number;
  pointsPerEvent: number;
  deductedPoints: number;
}

interface AnalysisResult {
  tripId: string;
  driverProfileId: string;
  policy: AnalysisPolicy;
  durationSeconds: number | null;
  routeCoverage: number | null;
  speedCoverage: number | null;
  events: DrivingEvent[];
}

export type TripAnalysis = AnalysisResult &
  (
    | { status: 'complete'; score: number; deductions: ScoreDeduction[] }
    | {
        status: 'insufficient-data';
        score: null;
        reason: 'invalid-duration' | 'short-trip' | 'low-speed-coverage';
      }
  );
