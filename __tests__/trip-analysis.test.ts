import {
  EVENT_LABELS,
  eventCountLabel,
  formatCoverage,
  formatDeduction,
  insufficientDataMessage,
  totalDeducted,
} from '@/lib/analysis-format';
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
  it('gives a full score to a steady trip', async () => {
    const { analysis } = await loadTripAnalysis(async () => trip(steady(70)), 'profile-1', 'trip-1');

    expect(analysis.status).toBe('complete');
    expect(analysis.score).toBe(100);
    expect(analysis.events).toHaveLength(0);
  });

  it('deducts points for a hard acceleration', async () => {
    const speeds = [...steady(30), 14, 18, 22, ...Array.from({ length: 40 }, () => 22)];
    const { analysis } = await loadTripAnalysis(async () => trip(speeds), 'profile-1', 'trip-1');

    expect(analysis.status).toBe('complete');
    if (analysis.status !== 'complete') return;
    const acceleration = analysis.deductions.find(deduction => deduction.kind === 'acceleration');
    expect(acceleration?.eventCount).toBe(1);
    expect(analysis.score).toBe(100 - totalDeducted(analysis.deductions));
    expect(analysis.score).toBeLessThan(100);
  });

  it('explains why a short trip has no score', async () => {
    const { analysis } = await loadTripAnalysis(async () => trip(steady(20)), 'profile-1', 'trip-1');

    expect(analysis.status).toBe('insufficient-data');
    if (analysis.status !== 'insufficient-data') return;
    expect(analysis.score).toBeNull();
    expect(insufficientDataMessage(analysis)).toContain('60 seconds');
  });

  it('passes a missing trip through so the screen can show it', async () => {
    const missing = async () => { throw new SavedTripNotFoundError(); };

    await expect(loadTripAnalysis(missing, 'profile-1', 'trip-1')).rejects.toBeInstanceOf(SavedTripNotFoundError);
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
  });
});
