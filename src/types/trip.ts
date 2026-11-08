/** Trip timestamps use ISO 8601 strings with an explicit timezone. */
export type SpeedUnit = 'm/s' | 'km/h';
export type TripSource = 'gps' | 'csv';
export type TripStatus = 'recording' | 'interrupted' | 'saving' | 'saved' | 'save-failed';

export interface TripSample {
  sequence: number;
  observedAt: string;
  latitude: number | null;
  longitude: number | null;
  speed: number | null;
  speedUnit: SpeedUnit;
  source: TripSource;
  qualityFlags: readonly string[];
}

export interface Trip {
  id: string;
  driverProfileId: string;
  startedAt: string | null;
  endedAt: string | null;
  source: TripSource;
  status: TripStatus;
  isExample?: boolean;
  interruptions?: readonly TripInterruption[];
  samples: readonly TripSample[];
}

export interface TripInterruption {
  startedAt: string;
  endedAt: string | null;
  reason: string;
}

export interface TripStatistics {
  durationSeconds: number | null;
  maximumSpeedKmh: number | null;
}

