import {
  EVENT_LABELS,
  eventCountLabel,
  formatCoverage,
  formatDeduction,
  insufficientDataMessage,
  totalDeducted,
} from '@/lib/analysis-format';
import { analyzeTrip, PROTOTYPE_ANALYSIS_POLICY } from '@/lib/driving-analysis';
import { SavedTripNotFoundError } from '@/lib/local-trip-store';
import { loadTripAnalysis } from '@/lib/trip-analysis';
import type { Trip, TripSample } from '@/types/trip';

const START = Date.UTC(2026, 10, 2, 15, 0, 0);

function sample(sequence: number, speed: number): TripSample {
  return {
    sequence,
    observedAt: new Date(START + (sequence - 1) * 1000).toISOString(),
    latitude: 43.45 + sequence * 0.0001,
    longitude: -80.49,
    speed,
    speedUnit: 'm/s',
    source: 'gps',
    qualityFlags: [],
  };
}

function trip(speeds: number[]): Trip {
  return {
    id: 'trip-1',
    driverProfileId: 'profile-1',
    startedAt: new Date(START).toISOString(),
    endedAt: new Date(START + (speeds.length - 1) * 1000).toISOString(),
    source: 'gps',
    status: 'saved',
    samples: speeds.map((speed, index) => sample(index + 1, speed)),
  };
}

const steady = (count: number) => Array.from({ length: count }, () => 10);

describe('loadTripAnalysis', () => {
  it('shows the stored score and policy, even when the current readings would score differently', async () => {
    const input = trip(steady(70));
    const stored = {
      ...analyzeTrip(input),
      status: 'complete' as const,
      score: 91,
      policy: { ...PROTOTYPE_ANALYSIS_POLICY, version: 'previous-rules' },
      deductions: [{ kind: 'braking' as const, eventCount: 1, pointsPerEvent: 9, deductedPoints: 9 }],
    };
    const getAnalysis = jest.fn(async () => stored);

    await expect(loadTripAnalysis(async () => input, getAnalysis, 'profile-1', 'trip-1'))
      .resolves.toEqual({ trip: input, analysis: stored });
    expect(getAnalysis).toHaveBeenCalledWith('profile-1', 'trip-1');
  });

  it('keeps insufficient data distinct from a missing stored result', async () => {
    const input = trip(steady(20));
    const stored = analyzeTrip(input);
    expect(stored.status).toBe('insufficient-data');
    if (stored.status === 'insufficient-data') {
      expect(insufficientDataMessage(stored)).toContain('60 seconds');
    }

    await expect(loadTripAnalysis(async () => input, async () => stored, 'profile-1', 'trip-1'))
      .resolves.toEqual({ trip: input, analysis: stored });
    await expect(loadTripAnalysis(async () => input, async () => null, 'profile-1', 'trip-1'))
      .resolves.toBeNull();
  });

  it('passes a missing trip through without fetching an analysis', async () => {
    const missing = async () => { throw new SavedTripNotFoundError(); };
    const getAnalysis = jest.fn(async () => null);

    await expect(loadTripAnalysis(missing, getAnalysis, 'profile-1', 'trip-1'))
      .rejects.toBeInstanceOf(SavedTripNotFoundError);
    expect(getAnalysis).not.toHaveBeenCalled();
  });

  it('passes a storage error through so the screen can offer a retry', async () => {
    const error = new Error('Cannot reach storage');
    const unavailable = async () => { throw error; };

    await expect(loadTripAnalysis(async () => trip(steady(70)), unavailable, 'profile-1', 'trip-1'))
      .rejects.toBe(error);
  });
});

describe('analysis formatting', () => {
  it('labels events and counts', () => {
    expect(EVENT_LABELS.braking).toBe('Hard braking');
    expect(eventCountLabel(1)).toBe('1 event');
    expect(eventCountLabel(0)).toBe('0 events');
    expect(eventCountLabel(3)).toBe('3 events');
  });

  it('formats coverage and deductions', () => {
    expect(formatCoverage(0.956)).toBe('95% coverage');
    expect(formatCoverage(0.696)).toBe('69% coverage');
    expect(formatCoverage(0.7)).toBe('70% coverage');
    expect(formatCoverage(1)).toBe('100% coverage');
    expect(formatCoverage(null)).toBe('Coverage unavailable');
    expect(formatDeduction(0)).toBe('0');
    expect(formatDeduction(7)).toBe('-7');
    expect(totalDeducted([{ kind: 'braking', eventCount: 1, pointsPerEvent: 7, deductedPoints: 7 }])).toBe(7);
  });
});
