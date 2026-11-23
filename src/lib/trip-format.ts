import type { TripSource, TripStatus } from '@/types/trip';

/**
 * Display formatting for trip values. Durations and speeds come from the statistics calculation
 * and are only turned into text here.
 *
 * `locale` and `timeZone` default to the device settings.
 */
export interface FormatOptions {
  locale?: string;
  timeZone?: string;
}

/** Placeholder shown where a measurement is unavailable. Zero is a real value and never uses it. */
export const UNAVAILABLE = '--';

export function parseTimestamp(value: string | null): Date | null {
  if (typeof value !== 'string' || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function format(value: string | null, options: Intl.DateTimeFormatOptions, { locale, timeZone }: FormatOptions) {
  const date = parseTimestamp(value);
  if (!date) return UNAVAILABLE;
  const key = JSON.stringify([locale, timeZone, timeZone ? null : date.getTimezoneOffset(), options]);
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    if (dateFormatters.size >= 32) dateFormatters.delete(dateFormatters.keys().next().value!);
    dateFormatters.set(key, formatter);
  }
  return formatter.format(date);
}

/** "November 2, 2026" */
export const formatLongDate = (value: string | null, o: FormatOptions = {}) =>
  format(value, { year: 'numeric', month: 'long', day: 'numeric' }, o);

/** "Nov 2" */
export const formatShortDate = (value: string | null, o: FormatOptions = {}) =>
  format(value, { month: 'short', day: 'numeric' }, o);

/** "November 2026" */
export const formatMonthYear = (value: string | null, o: FormatOptions = {}) =>
  format(value, { year: 'numeric', month: 'long' }, o);

/** "3:18 PM" */
export const formatTime = (value: string | null, o: FormatOptions = {}) =>
  format(value, { hour: 'numeric', minute: '2-digit' }, o);

/** "3:18:04 PM" */
export const formatTimeWithSeconds = (value: string | null, o: FormatOptions = {}) =>
  format(value, { hour: 'numeric', minute: '2-digit', second: '2-digit' }, o);

/**
 * "11 min 02 sec", "45 sec", "1 h 05 min". Rounds to whole seconds for display only.
 * Returns the placeholder for null / non-finite / negative input; 0 is "0 sec".
 */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return UNAVAILABLE;
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  if (minutes > 0) return `${minutes} min ${String(secs).padStart(2, '0')} sec`;
  return `${secs} sec`;
}

/** One decimal place, e.g. "83.7" or "0.0". Returns the placeholder when unavailable. */
export function formatSpeedKmh(kmh: number | null): string {
  if (kmh === null || !Number.isFinite(kmh) || kmh < 0) return UNAVAILABLE;
  return kmh.toFixed(1);
}

/** Trips recorded on the phone are "Live"; trips loaded from a CSV file are "Imported". */
export function sourceLabel(source: TripSource): string {
  return source === 'gps' ? 'Live' : 'Imported';
}

export function statusLabel(status: TripStatus): string {
  switch (status) {
    case 'saved':
      return 'Saved';
    case 'interrupted':
      return 'Interrupted';
    case 'recording':
      return 'Recording';
    case 'saving':
      return 'Saving';
    case 'save-failed':
      return 'Not saved';
  }
}
