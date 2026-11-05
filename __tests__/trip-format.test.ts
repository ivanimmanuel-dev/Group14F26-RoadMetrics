import {
  formatDuration,
  formatLongDate,
  formatMonthYear,
  formatShortDate,
  formatSpeedKmh,
  formatTimeWithSeconds,
  sourceLabel,
  statusLabel,
  UNAVAILABLE,
} from '@/lib/trip-format';

const utc = { locale: 'en-CA', timeZone: 'UTC' };

describe('trip formatting', () => {
  it('turns seconds into readable durations', () => {
    expect(formatDuration(662)).toBe('11 min 02 sec');
    expect(formatDuration(45)).toBe('45 sec');
    expect(formatDuration(3900)).toBe('1 h 05 min');
    expect(formatDuration(0)).toBe('0 sec');
  });

  it('shows unavailable, not zero, for missing or invalid values', () => {
    expect(formatDuration(null)).toBe(UNAVAILABLE);
    expect(formatDuration(-1)).toBe(UNAVAILABLE);
    expect(formatDuration(Number.NaN)).toBe(UNAVAILABLE);
    expect(formatSpeedKmh(null)).toBe(UNAVAILABLE);
    expect(formatSpeedKmh(Number.POSITIVE_INFINITY)).toBe(UNAVAILABLE);
  });

  it('keeps a real zero speed different from a missing one', () => {
    expect(formatSpeedKmh(0)).toBe('0.0');
    expect(formatSpeedKmh(83.66)).toBe('83.7');
  });

  it('formats dates and times, and flags timestamps it cannot read', () => {
    expect(formatLongDate('2026-11-02T15:18:04Z', utc)).toBe('November 2, 2026');
    expect(formatShortDate('2026-11-02T15:18:04Z', utc)).toBe('Nov 2');
    expect(formatMonthYear('2026-11-02T15:18:04Z', utc)).toBe('November 2026');
    expect(formatTimeWithSeconds('2026-11-02T15:18:04Z', utc)).toMatch(/3:18:04/);
    expect(formatLongDate(null)).toBe(UNAVAILABLE);
    expect(formatLongDate('not a date')).toBe(UNAVAILABLE);
  });

  it('labels sources and statuses in words', () => {
    expect(sourceLabel('gps')).toBe('Live');
    expect(sourceLabel('csv')).toBe('Imported');
    expect(statusLabel('interrupted')).toBe('Interrupted');
    expect(statusLabel('save-failed')).toBe('Not saved');
  });
});
